import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { app, setDatabaseReady } from '../../app';
import { errorHandler } from '../../middleware/errorHandler';
import studentsRoutes from './students.routes';

type TestStudent = { id: string; studentNumber: string; enrollmentId: string; status: string; address?: string | null; createdAt: Date; updatedAt: Date };
const db = prisma as unknown as {
  user: { findUnique: (...args: unknown[]) => Promise<unknown> };
  student: { findMany: (...args: unknown[]) => Promise<TestStudent[]>; count: (...args: unknown[]) => Promise<number>; findUnique: (...args: unknown[]) => Promise<TestStudent | null>; update: (...args: unknown[]) => Promise<TestStudent> };
  auditLog: { create: (...args: unknown[]) => Promise<unknown> };
  $queryRaw: (...args: unknown[]) => Promise<unknown>;
};
const student: TestStudent = { id: '10000000-0000-4000-8000-000000000001', studentNumber: 'JTA-001', enrollmentId: '00000000-0000-4000-8000-000000000001', status: 'REGISTERED', createdAt: new Date(), updatedAt: new Date() };
let server: ReturnType<express.Application['listen']>; let baseUrl = ''; let applicationServer: ReturnType<express.Application['listen']>; let applicationUrl = '';
function token(role: 'ADMIN' | 'MANAGER' | 'AGENT') { return jwt.sign({ id: `test-${role.toLowerCase()}` }, env.JWT_SECRET, { expiresIn: '5m' }); }
async function request(method: string, path: string, role?: 'ADMIN' | 'MANAGER' | 'AGENT', body?: unknown) {
  const response = await fetch(`${baseUrl}${path}`, { method, headers: { ...(role ? { Authorization: `Bearer ${token(role)}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) as Record<string, unknown> : {}; } catch { data = {}; }
  return { status: response.status, data };
}
before(async () => {
  db.user.findUnique = async args => { const id = (args as { where: { id: string } }).where.id; const role = id === 'test-admin' ? 'ADMIN' : id === 'test-manager' ? 'MANAGER' : 'AGENT'; return { id, role, isActive: true }; };
  db.student.findMany = async args => { const query = args as { where?: { status?: string; OR?: Array<Record<string, unknown>> }; skip?: number; take?: number }; let rows = [student]; if (query.where?.status) rows = rows.filter(row => row.status === query.where?.status); const numberFilter = query.where?.OR?.find(item => 'studentNumber' in item)?.studentNumber as { contains?: string } | undefined; if (numberFilter?.contains) rows = rows.filter(row => row.studentNumber.toLowerCase().includes(numberFilter.contains!.toLowerCase())); return rows.slice(query.skip ?? 0, (query.skip ?? 0) + (query.take ?? 25)); };
  db.student.count = async args => (await db.student.findMany(args)).length;
  db.student.findUnique = async args => student.id === (args as { where: { id: string } }).where.id ? student : null;
  db.student.update = async args => { const input = args as { where: { id: string }; data: Partial<TestStudent> }; if (input.where.id !== student.id) throw new Error('not found'); Object.assign(student, input.data, { updatedAt: new Date() }); return student; };
  db.auditLog.create = async () => ({ id: 'audit' }); db.$queryRaw = async () => { throw new Error('database unavailable'); };
  const studentTestApp = express(); studentTestApp.use(express.json()); studentTestApp.use('/api/students', studentsRoutes); studentTestApp.use(errorHandler); server = studentTestApp.listen(0, '127.0.0.1'); await new Promise<void>(resolve => server.once('listening', resolve)); const address = server.address(); if (!address || typeof address === 'string') throw new Error('test server did not start'); baseUrl = `http://127.0.0.1:${address.port}/api`;
  setDatabaseReady(false); applicationServer = app.listen(0, '127.0.0.1'); await new Promise<void>(resolve => applicationServer.once('listening', resolve)); const appAddress = applicationServer.address(); if (!appAddress || typeof appAddress === 'string') throw new Error('application test server did not start'); applicationUrl = `http://127.0.0.1:${appAddress.port}/api`;
});
after(async () => { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await new Promise<void>((resolve, reject) => applicationServer.close(error => error ? reject(error) : resolve())); });

test('student reads enforce authentication and roles; creation goes through enrollment', async () => {
  assert.equal((await request('GET', '/students')).status, 401);
  assert.equal((await request('GET', '/students', 'AGENT')).status, 403);
  assert.equal((await request('POST', '/students', 'MANAGER', { enrollmentId: student.enrollmentId, studentNumber: 'JTA-002' })).status, 404);
});
test('manager can search and update a student created with an enrollment', async () => {
  const search = await request('GET', '/students?search=JTA-001', 'MANAGER'); assert.equal(search.status, 200); assert.equal(search.data.total, 1);
  const updated = await request('PATCH', `/students/${student.id}`, 'MANAGER', { status: 'ACTIVE', address: 'Damascus' }); assert.equal(updated.status, 200); assert.equal(updated.data.status, 'ACTIVE'); assert.equal(updated.data.address, 'Damascus');
});
test('health reports database readiness without exposing API routes', async () => {
  const unavailable = await fetch(`${applicationUrl}/health`); assert.equal(unavailable.status, 503); assert.deepEqual(await unavailable.json(), { status: 'unavailable' }); assert.equal((await fetch(`${applicationUrl}/students`)).status, 503);
  db.$queryRaw = async () => []; const ready = await fetch(`${applicationUrl}/health`); assert.equal(ready.status, 200); assert.equal((await ready.json() as { status: string }).status, 'ok');
});
