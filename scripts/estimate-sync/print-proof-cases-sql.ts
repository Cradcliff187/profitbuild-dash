// Prints the query that checks the database's copy of the send rule against proofCases.ts.
//   npx tsx scripts/estimate-sync/print-proof-cases-sql.ts
import { proofCasesSql } from './proofCases';

console.log(proofCasesSql());
