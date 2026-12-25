import assert from 'node:assert/strict';
import test from 'node:test';

const url = 'http://nginx/graphql';
const replicas = new Set();

async function send(query, variables) {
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
  return response.json();
}

async function graphql(query, variables, expectedError) {
  const { data, errors } = await send(query, variables);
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

await test('invalid requests leave all balances and history intact', async () => {
  const cases = [
    ['deposit(accountId:101,amount:"-1")', /decimal/],
    ['deposit(accountId:101,amount:"1.001")', /decimal/],
    ['deposit(accountId:101,amount:"0")', /Invalid amount/],
    ['deposit(accountId:999,amount:"10")', /not found/],
    ['withdraw(accountId:101,amount:"5423.69")', /Insufficient/],
    ['transfer(fromAccountId:101,toAccountId:101,amount:"1")', /distinct/],
    ['transfer(fromAccountId:101,toAccountId:103,amount:"1")', /Currency/],
  ];
  const before = await wallet('Alice');
  for (const [operation, reason] of cases) {
    await graphql(`mutation { ${operation} { id } }`, {}, reason);
  }
  assert.deepEqual(await wallet('Alice'), before);
});

await test('parallel retries return the same deposit on both replicas', async () => {
  replicas.clear();
  const topUp =
    'mutation { deposit(accountId:104, amount:"0.30", requestId:"order-1") { id amount createdAt } }';
  const receipts = await Promise.all(
    Array.from({ length: 10 }, () => graphql(topUp)),
  );
  assert.equal(replicas.size, 2);
  const first = receipts[0].deposit;
  assert.equal(first.id, 71);
  assert.equal(first.amount, '0.30');
  for (const receipt of receipts) assert.deepEqual(receipt.deposit, first);
  await graphql(topUp.replace('0.30', '0.31'), {}, /already used/);
  await graphql(topUp.replace('104', '302'), {}, /already used/);
  const gbp = (await wallet('Alice')).accounts[3];
  assert.equal(gbp.balance, '0.30');
  assert.deepEqual(gbp.transactions, [
    { ...first, status: 'COMPLETED', direction: 'CREDIT' },
  ]);
});

await test('concurrent withdrawals cannot spend the same cents twice', async () => {
  const results = await Promise.all(
    Array.from({ length: 12 }, () =>
      send('mutation { withdraw(accountId:104, amount:"0.10") { id } }'),
    ),
  );
  assert.equal(results.filter((r) => r.data?.withdraw).length, 3);
  assert.equal(
    results.filter(
      (r) => r.errors?.[0].message === 'Insufficient available funds',
    ).length,
    9,
  );
  assert.equal((await wallet('Alice')).accounts[3].available, '0.00');
});

await test('opposite transfers conserve money and stay out of monthly totals', async () => {
  const before = await wallet('Alice');
  const move = (src, dst) =>
    graphql(
      `mutation { transfer(fromAccountId:${src},toAccountId:${dst},amount:"1.01"){id} }`,
    );
  await Promise.all([move(101, 102), move(102, 101), move(101, 102)]);
  const after = await wallet('Alice');
  assert.equal(after.accounts[0].balance, '5722.67');
  assert.equal(after.accounts[1].balance, '502.24');
  assert.deepEqual(after.monthlyStats, before.monthlyStats);
});

await test('one transfer appears on both accounts with opposite directions', async () => {
  const operation =
    'mutation { transfer(fromAccountId:101,toAccountId:201,amount:"0.02",requestId:"p1") { id fromAccountId toAccountId } }';
  const [{ transfer }, retry] = await Promise.all([
    graphql(operation),
    graphql(operation),
  ]);
  assert.deepEqual(transfer, retry.transfer);
  assert.equal(transfer.fromAccountId, 101);
  assert.equal(transfer.toAccountId, 201);
  for (const [name, balance, direction] of [
    ['Alice', '5722.65', 'DEBIT'],
    ['Bob', '620.59', 'CREDIT'],
  ]) {
    const [account] = (await wallet(name)).accounts;
    assert.equal(account.balance, balance);
    const matches = account.transactions.filter((t) => t.id === transfer.id);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].direction, direction);
  }
});

await test('preserves cents above the safe integer range', async () => {
  const amount = '9999999999999999.99';
  const { deposit } = await graphql(
    'mutation ($amount:String!) { deposit(accountId:302,amount:$amount){amount} }',
    { amount },
  );
  assert.equal(deposit.amount, amount);
  assert.equal((await wallet('Charlie')).accounts[1].balance, amount);
});
