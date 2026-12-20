process.env.NODE_ENV = 'test';
process.env.MONGO_URI = process.env.MONGO_URI_TEST || 'mongodb://localhost:27017/stocksense_test?replicaSet=rs0';
const { test } = require('node:test');
const { expect } = require('./expect');
const request = require('supertest');
const { createApp } = require('../src/app');

test('Swagger UI and the OpenAPI spec are served', async () => {
  const app = createApp();
  const ui = await request(app).get('/api/docs/');
  expect(ui.status).toBe(200);
  const spec = await request(app).get('/api/docs.json');
  expect(spec.status).toBe(200);
  expect(spec.body.openapi).toBe('3.1.0');
  expect(spec.body.paths['/sales'].post.requestBody.content['application/json'].schema.required.includes('items')).toBe(true);
  expect(spec.body.paths['/receipts/verify/{number}'].get.security).toEqual([]);
});
