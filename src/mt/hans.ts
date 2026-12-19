import { convertWith, parseTable, type Table } from './hant';
import { HK_REVERSE_CHARACTERS, HK_REVERSE_PHRASES, TS_CHARACTERS, TS_PHRASES } from './hansData';

let tables: { traditional: Table; simplified: Table } | undefined;

/** Convert Traditional and Hong Kong character forms to Simplified Chinese. */
export function toSimplified(text: string): string {
  tables ??= {
    traditional: parseTable(HK_REVERSE_CHARACTERS, HK_REVERSE_PHRASES),
    simplified: parseTable(TS_CHARACTERS, TS_PHRASES),
  };
  return convertWith(convertWith(text, tables.traditional), tables.simplified);
}
