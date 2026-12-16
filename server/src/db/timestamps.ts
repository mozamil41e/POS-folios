import {
  ColumnNode,
  OperationNodeTransformer,
  PrimitiveValueListNode,
  ReferenceNode,
  ValueListNode,
  ValueNode,
  ValuesNode,
  type BinaryOperationNode,
  type ColumnUpdateNode,
  type InsertQueryNode,
  type KyselyPlugin,
  type OperationNode,
  type PluginTransformQueryArgs,
  type PluginTransformResultArgs,
  type QueryResult,
  type RootOperationNode,
  type UnknownRow,
} from 'kysely';

/**
 * Time stamps between the code and MySQL / MariaDB (R3.3).
 *
 * The code keeps writing and reading the ISO strings it always used
 * (`new Date().toISOString()`, e.g. 2026-11-28T12:34:56.789Z): the API and the
 * UI see no change. MySQL in strict mode refuses that form, so:
 * - writing: this plugin turns such a string into 2026-11-28 12:34:56.789
 *   (UTC, as every connection's time zone is), but only when it goes into a
 *   time stamp column, in an insert, an update or a comparison; text that
 *   happens to look like a date in any other column is left alone;
 * - reading: mysql2's typeCast (mysql.ts) turns every DATETIME back into ISO.
 * Raw `sql` templates are not transformed: pass mysqlDateTime(...) there.
 * The schema test checks that TIMESTAMP_COLUMNS lists every DATETIME column.
 */
export const TIMESTAMP_COLUMNS: ReadonlySet<string> = new Set([
  'created_at',
  'updated_at',
  'expires_at',
  'last_login_at',
  'voided_at',
  'received_at',
  'window_started_at',
  'locked_until',
  'logo_updated_at',
  'image_updated_at',
  'opened_at',
  'closed_at',
]);

const ISO_UTC = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?)Z$/;

/** 2026-11-28T12:34:56.789Z → 2026-11-28 12:34:56.789; anything else unchanged. */
export function mysqlDateTime(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const match = ISO_UTC.exec(value);
  return match ? `${match[1]} ${match[2]}` : value;
}

/** 2026-11-28 12:34:56.789 (a DATETIME read in UTC) → 2026-11-28T12:34:56.789Z. */
export function isoFromMysql(text: string): string {
  return `${text.replace(' ', 'T')}Z`;
}

function isTimestampColumn(node: OperationNode): boolean {
  const column = ReferenceNode.is(node) ? node.column : node;
  return ColumnNode.is(column) && TIMESTAMP_COLUMNS.has(column.column.name);
}

function convertValue(node: OperationNode): OperationNode {
  if (!ValueNode.is(node)) return node;
  const converted = mysqlDateTime(node.value);
  return converted === node.value ? node : ValueNode.create(converted);
}

class TimestampTransformer extends OperationNodeTransformer {
  protected override transformInsertQuery(node: InsertQueryNode): InsertQueryNode {
    const result = super.transformInsertQuery(node);
    const stamped = (result.columns ?? []).map((c) => TIMESTAMP_COLUMNS.has(c.column.name));
    if (!result.values || !ValuesNode.is(result.values) || !stamped.includes(true)) return result;
    const rows = result.values.values.map((row) => {
      if (PrimitiveValueListNode.is(row)) {
        return PrimitiveValueListNode.create(row.values.map((v, i) => (stamped[i] ? mysqlDateTime(v) : v)));
      }
      if (ValueListNode.is(row)) {
        return ValueListNode.create(row.values.map((v, i) => (stamped[i] ? convertValue(v) : v)));
      }
      return row;
    });
    return { ...result, values: ValuesNode.create(rows) };
  }

  protected override transformColumnUpdate(node: ColumnUpdateNode): ColumnUpdateNode {
    const result = super.transformColumnUpdate(node);
    return isTimestampColumn(result.column) ? { ...result, value: convertValue(result.value) } : result;
  }

  protected override transformBinaryOperation(node: BinaryOperationNode): BinaryOperationNode {
    const result = super.transformBinaryOperation(node);
    return isTimestampColumn(result.leftOperand) ? { ...result, rightOperand: convertValue(result.rightOperand) } : result;
  }
}

export class TimestampPlugin implements KyselyPlugin {
  readonly #transformer = new TimestampTransformer();

  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    return this.#transformer.transformNode(args.node);
  }

  async transformResult(args: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return args.result;
  }
}
