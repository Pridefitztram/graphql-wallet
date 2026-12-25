import assert from 'node:assert/strict';
import test from 'node:test';

const url = 'http://nginx/graphql';
const replicas = new Set();

async function graphql(query, variables, expectedError) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.API_TOKEN}`,
    },
    body: JSON.stringify({ query, variables }),
  });
  assert.equal(response.status, 200);
  const replica = response.headers.get('x-replica');
  assert.ok(replica);
  replicas.add(replica);
  const { data, errors } = await response.json();
  if (expectedError) {
    assert.equal(errors?.[0].extensions.code, 'BAD_USER_INPUT');
    assert.match(errors[0].message, expectedError);
    return;
  }
  assert.equal(errors, undefined, JSON.stringify(errors));
  return data;
}

async function wallet(name) {
  const result = await graphql(
    `
      query ($name: String!) {
        user(name: $name) {
          accounts {
            id
            balance
            available
            transactions {
              id
              amount
              createdAt
              status
              direction
            }
          }
          monthlyStats {
            month
            currency
            income
            expense
            count
          }
        }
      }
    `,
    { name },
  );
  return result.user;
}

await test('requires a bearer token in service mode', async () => {
  assert.equal((await fetch(url)).status, 401);
});

await test('matches the complete name, including case', async () => {
  assert.equal(await wallet('Ali'), null);
  assert.equal((await wallet('alice')).accounts[0].id, 401);
  assert.deepEqual(await wallet('Dave'), { accounts: [], monthlyStats: [] });
});

await test('distinguishes open holds, partial settlements and failed payments', async () => {
  const { accounts } = await wallet('Alice');
  assert.deepEqual(
    accounts.map((a) => [a.id, a.balance, a.available]),
    [
      [101, '5723.68', '5423.68'],
      [102, '501.23', '301.23'],
      [103, '972.62', '972.62'],
      [104, '0.00', '0.00'],
    ],
  );
  assert.equal(accounts[0].transactions.length, 30);
  assert.deepEqual(accounts[3].transactions, []);
  assert.equal((await wallet('Bob')).accounts[2].available, '116.67');
  assert.equal((await wallet('Charlie')).accounts[0].balance, '1047.23');
});

await test('uses UTC, keeps currencies separate and counts reversals when posted', async () => {
  const { monthlyStats } = await wallet('Bob');
  const march = monthlyStats.filter((m) => m.month === '2026-03');
  assert.deepEqual(
    march.map((m) => [m.currency, m.expense]),
    [
      ['EUR', '0.70'],
      ['USD', '489.18'],
    ],
  );
  assert.deepEqual(monthlyStats.at(-1), {
    month: '2026-04',
    currency: 'USD',
    income: '400.00',
    expense: '400.00',
    count: 2,
  });
  const result = await graphql(`
    {
      user(name: "Charlie") {
        accounts {
          ...history
        }
      }
    }
    fragment history on Account {
      items: transactions {
        createdAt
      }
    }
  `);
  assert.equal(
    result.user.accounts[0].items[0].createdAt,
    '2026-01-01T01:00:00.000Z',
  );
});
