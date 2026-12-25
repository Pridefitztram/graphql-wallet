import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { graphql } from 'graphql';
import { AppModule } from '../dist/app.module.js';
import { AppResolver } from '../dist/app.resolver.js';

let app, schema;

before(async () => {
  app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });
  await app.init();
  schema = app.get(GraphQLSchemaHost).schema;
});

after(async () => app.close());

test('starts the API and resolves ping', async () => {
  const result = await graphql({ schema, source: '{ping}' });
  assert.equal(result.errors, undefined);
  assert.equal(result.data.ping, 'pong');
});

test('each alias requests only its own fields, including fragments and directives', async (t) => {
  const resolver = app.get(AppResolver);
  const original = resolver.db;
  const statements = new Map();
  t.after(() => {
    resolver.db = original;
  });
  resolver.db = {
    $queryRaw: async (sql) => {
      assert.equal(statements.has(sql.values[0]), false);
      statements.set(sql.values[0], sql.text);
      return [];
    },
  };
  const result = await graphql({
    schema,
    variableValues: { show: false },
    source: `query ($show:Boolean!){
      a:user(name:"Alice"){accounts{...details}}
      b:user(name:"Bob"){monthlyStats{income}}
      c:user(name:"Charlie"){accounts{history:transactions{amount}}}
    }
    fragment details on Account {balance transactions @include(if:$show) { amount }}`,
  });
  assert.equal(result.errors, undefined);
  assert.equal(statements.size, 3);
  assert.match(statements.get('Alice'), /account_funds/);
  assert.doesNotMatch(statements.get('Alice'), /account_entries|monthly_flows/);
  assert.doesNotMatch(statements.get('Bob'), /account_funds|account_entries/);
  assert.match(statements.get('Bob'), /monthly_flows/);
  assert.match(statements.get('Charlie'), /account_entries/);
});
