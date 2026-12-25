import { Prisma } from './generated/prisma/client.js';

const history = Prisma.sql`
  SELECT jsonb_agg(
    jsonb_build_object(
      'id', id, 'amount', abs(delta)::text, 'status', status,
      'direction', CASE WHEN delta > 0 THEN 'CREDIT' ELSE 'DEBIT' END,
      'createdAt', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ) ORDER BY created_at, id
  )
  FROM account_entries WHERE account_id = a.id
`;

const monthlyStats = Prisma.sql`
  SELECT jsonb_agg(
    jsonb_build_object(
      'currency', currency, 'month', month, 'income', income::text,
      'expense', expense::text, 'count', count
    ) ORDER BY month, currency
  )
  FROM monthly_flows WHERE user_id = u.id
`;

function collection(requested: boolean, sql: Prisma.Sql) {
  return requested
    ? Prisma.sql`coalesce((${sql}), '[]'::jsonb)`
    : Prisma.sql`'[]'::jsonb`;
}

export function statement(name: string, fields: Set<string>) {
  const transactions = collection(fields.has('transactions'), history);
  const accounts = Prisma.sql`
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', a.id, 'currency', a.currency, 'balance', a.balance::text,
        'available', a.available::text, 'transactions', ${transactions}
      ) ORDER BY a.id
    )
    FROM account_funds a WHERE a.user_id = u.id
  `;
  return Prisma.sql`
    SELECT u.name,
           ${collection(fields.has('accounts'), accounts)} AS accounts,
           ${collection(fields.has('monthlyStats'), monthlyStats)} AS "monthlyStats"
    FROM users u WHERE u.name = ${name}
  `;
}
