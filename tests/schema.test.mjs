import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import { graphql } from 'graphql';
import { AppModule } from '../dist/app.module.js';

test('starts the API and resolves ping', async (t) => {
  const app = await NestFactory.create(AppModule, {
    logger: false,
    abortOnError: false,
  });
  t.after(() => app.close());
  await app.init();
  const { schema } = app.get(GraphQLSchemaHost);
  const result = await graphql({ schema, source: '{ping}' });
  assert.equal(result.errors, undefined);
  assert.equal(result.data.ping, 'pong');
});
