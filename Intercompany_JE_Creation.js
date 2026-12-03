/**
 * @NApiVersion 2.1
 * @NScriptType MapReduceScript
 */
define(['N/search', 'N/record', 'N/format', 'N/log'], (search, record, format, log) => {

    const DRY_RUN = false; // true = log only, no JE created | false = create JE

    const getInputData = () => [1];

    const map = () => {
        try {
            const today = new Date();
            const from = new Date(today.getFullYear(), today.getMonth()-1, 1);
            const to = new Date(today.getFullYear(), today.getMonth(), 0);
            const fromDate = format.format({ value: from, type: format.Type.DATE });
            const toDate = format.format({ value: to, type: format.Type.DATE });

            log.audit('1. Script Started', { fromDate, toDate, subsidiary: 2, dryRun: DRY_RUN });

            const column = search.createColumn({
                name: 'formulanumeric',
                formula: 'NVL({debitamount},0)-NVL({creditamount},0)',
                summary: search.Summary.SUM
            });

            const result = search.create({
                type: 'transaction',
                filters: [
                    ['posting', 'is', 'T'], 'AND',
                    ['account', 'anyof', 1153], 'AND',
                    ['subsidiary', 'anyof', 2], 'AND',
                    ['trandate', 'within', 'lastmonth']
                ],
                columns: [column]
            }).run().getRange({ start: 0, end: 1 });

            const rawBalance = Number(result[0]?.getValue(column) || 0);
            const amount = Math.round(Math.abs(rawBalance) * 100) / 100;

            log.audit('2. COGS Balance', { rawBalance, amount });

            if (!amount) {
                log.audit('Skipped', 'Balance is zero');
                return;
            }

            if (DRY_RUN) {
                log.audit('DRY RUN - Journal Entry NOT created', {
                    subsidiary: 2,
                    date: toDate,
                    memo: `Intercompany COGS Adjustment - ${toDate}`,
                    lines: [
                        { account: 417, debit: amount },
                        { account: 1153, credit: amount }
                    ]
                });
                return;
            }

            const je = record.create({ type: record.Type.JOURNAL_ENTRY, isDynamic: true });
            je.setValue({ fieldId: 'subsidiary', value: 2 });
            je.setValue({ fieldId: 'trandate', value: to });
            je.setValue({ fieldId: 'memo', value: `Intercompany COGS Adjustment - ${toDate}` });

            log.audit('3. JE Header Created', { subsidiary: 2, date: toDate });

            [{ account: 417, field: 'debit' }, { account: 1153, field: 'credit' }].forEach(line => {
                je.selectNewLine({ sublistId: 'line' });
                je.setCurrentSublistValue({ sublistId: 'line', fieldId: 'account', value: line.account });
                je.setCurrentSublistValue({ sublistId: 'line', fieldId: line.field, value: amount });
                je.commitLine({ sublistId: 'line' });

                log.audit('4. JE Line Added', { account: line.account, type: line.field, amount });
            });

            log.audit('5. Saving Journal Entry', { amount, date: toDate });

            const jeId = je.save();

            log.audit('6. Journal Created Successfully', { jeId, amount, toDate });

        } catch (e) {
            log.error('Intercompany JE Failed', {
                name: e.name,
                message: e.message,
                stack: e.stack
            });
        }
    };

    return { getInputData, map };
});