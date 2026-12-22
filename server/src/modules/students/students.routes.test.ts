import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { app, setDatabaseReady } from '../../app';
import { errorHandler } from '../../middleware/errorHandler';
import studentsRoutes from './students.routes';

type TestStudent = {
  id: string;
  studentNumber: string;
  enrollmentId: string;
  status: string;
  address?: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const db = prisma as unknown as {
  user: { findUnique: (...args: unknown[]) => Promise<unknown> };
  enrollment: { findUnique: (...args: unknown[]) => Promise<unknown> };
  student: {
    findMany: (...args: unknown[]) => Promise<TestStudent[]>;
    count: (...args: unknown[]) => Promise<number>;
    findUnique: (...args: unknown[]) => Promise<TestStudent | null>;
    create: (...args: unknown[]) => Promise<TestStudent>;
    update: (...args: unknown[]) => Promise<TestStudent>;
  };
  auditLog: { create: (...args: unknown[]) => Promise<unknown> };
  $queryRaw: (...args: unknown[]) => Promise<unknown>;
};

const students: TestStudent[] = [];
const enrollmentOne = '00000000-0000-4000-8000-000000000001';
const enrollmentTwo = '00000000-0000-4000-8000-000000000002';
const existingEnrollments = new Set([enrollmentOne, enrollmentTwo]);
let server: ReturnType<express.Application['listen']>;
let baseUrl = '';
let applicationServer: ReturnType<express.Application['listen']>;
let applicationUrl = '';

function token(role: 'ADMIN' | 'MANAGER' | 'AGENT') {
  return jwt.sign({ id: `test-${role.toLowerCase()}` }, env.JWT_SECRET, { expiresIn: '5m' });
}

async function request(method: string, path: string, role?: 'ADMIN' | 'MANAGER' | 'AGENT', body?: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(role ? { Authorization: `Bearer ${token(role)}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() as Record<string, unknown> };
}

before(async () => {
  db.user.findUnique = async (args) => {
    const id = (args as { where: { id: string } }).where.id;
    const role = id === 'test-admin' ? 'ADMIN' : id === 'test-manager' ? 'MANAGER' : 'AGENT';
    return { id, role, isActive: true };
  };
  db.enrollment.findUnique = async (args) => {
    const id = (args as { where: { id: string } }).where.id;
    return existingEnrollments.has(id) ? { id } : null;
  };
  db.student.findMany = async (args) => {
    const query = args as { where?: { status?: string; OR?: Array<Record<string, unknown>> }; skip?: number; take?: number };
    let rows = [...students];
    if (query.where?.status) rows = rows.filter((s) => s.status === query.where?.status);
    const search = query.where?.OR?.[0]?.studentNumber as { contains?: string } | undefined;
    if (search?.contains) rows = rows.filter((s) => s.studentNumber.toLowerCase().includes(search.contains!.toLowerCase()));
    return rows.slice(query.skip ?? 0, (query.skip ?? 0) + (query.take ?? 25));
  };
  db.student.count = async (args) => (await db.student.findMany(args)).length;
  db.student.findUnique = async (args) => students.find((s) => s.id === (args as { where: { id: string } }).where.id) ?? null;
  db.student.create = async (args) => {
    const data = (args as { data: Omit<TestStudent, 'id' | 'createdAt' | 'updatedAt'> }).data;
    if (students.some((s) => s.studentNumber === data.studentNumber || s.enrollmentId === data.enrollmentId)) {
      throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002', clientVersion: '6.19.3', meta: { target: ['studentNumber'] },
      });
    }
    const now = new Date();
    const created = { ...data, id: `10000000-0000-4000-8000-${String(students.length + 1).padStart(12, '0')}`, createdAt: now, updatedAt: now } as TestStudent;
    students.push(created);
    return created;
  };
  db.student.update = async (args) => {
    const input = args as { where: { id: string }; data: Partial<TestStudent> };
    const found = students.find((s) => s.id === input.where.id);
    if (!found) throw new Prisma.PrismaClientKnownRequestError('Record not found', { code: 'P2025', clientVersion: '6.19.3' });
    Object.assign(found, input.data, { updatedAt: new Date() });
    return found;
  };
  db.auditLog.create = async () => ({ id: 'audit' });
  db.$queryRaw = async () => { throw new Error('database unavailable'); };

  const studentTestApp = express();
  studentTestApp.use(express.json());
  studentTestApp.use('/api/students', studentsRoutes);
  studentTestApp.use(errorHandler);
  server = studentTestApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server did not start');
  baseUrl = `http://127.0.0.1:${address.port}/api`;

  setDatabaseReady(false);
  applicationServer = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => applicationServer.once('listening', resolve));
  const applicationAddress = applicationServer.address();
  if (!applicationAddress || typeof applicationAddress === 'string') throw new Error('application test server did not start');
  applicationUrl = `http://127.0.0.1:${applicationAddress.port}/api`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await new Promise<void>((resolve, reject) => applicationServer.close((error) => error ? reject(error) : resolve()));
});

test('student endpoints enforce authentication and roles', async () => {
  assert.equal((await request('GET', '/students')).status, 401);
  assert.equal((await request('GET', '/students', 'AGENT')).status, 403);
  assert.equal((await request('POST', '/students', 'AGENT', { enrollmentId: enrollmentOne, studentNumber: 'JTA-001' })).status, 403);
});

test('manager can create, search, and update a student', async () => {
  const created = await request('POST', '/students', 'MANAGER', { enrollmentId: enrollmentOne, studentNumber: 'JTA-001' });
  assert.equal(created.status, 201);
  assert.equal(created.data.studentNumber, 'JTA-001');

  const search = await request('GET', '/students?search=JTA-001', 'MANAGER');
  assert.equal(search.status, 200);
  assert.equal(search.data.total, 1);

  const updated = await request('PATCH', `/students/${String(created.data.id)}`, 'MANAGER', { status: 'ACTIVE', address: 'Damascus' });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.status, 'ACTIVE');
  assert.equal(updated.data.address, 'Damascus');
});

test('student number uniqueness rejects a duplicate on another enrollment', async () => {
  const duplicate = await request('POST', '/students', 'MANAGER', { enrollmentId: enrollmentTwo, studentNumber: 'JTA-001' });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.data.error, 'UNIQUE_CONSTRAINT');
});

test('HTTP binds and health reports database readiness without exposing API routes', async () => {
  const unavailableHealth = await fetch(`${applicationUrl}/health`);
  const unavailableBody = await unavailableHealth.text();
  assert.equal(unavailableHealth.status, 503, unavailableBody);
  assert.deepEqual(JSON.parse(unavailableBody), { status: 'unavailable' });
  assert.equal((await fetch(`${applicationUrl}/students`)).status, 503);

  db.$queryRaw = async () => [];
  const readyHealth = await fetch(`${applicationUrl}/health`);
  assert.equal(readyHealth.status, 200);
  assert.equal((await readyHealth.json() as { status: string }).status, 'ok');
});
