// Isolated smoke test for academy student registration. Refuses the configured DB
// and only runs against a separately named _test or _smoke PostgreSQL database.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(serverDir, '.env') });
const smokeUrl = (process.env.SMOKE_DATABASE_URL || '').trim();
const configuredUrl = (process.env.DATABASE_URL || '').trim();
let dbName = '';
try { dbName = decodeURIComponent(new URL(smokeUrl).pathname.slice(1)); } catch {}
if (!smokeUrl || smokeUrl === configuredUrl || !/(?:_test|_smoke)$/i.test(dbName)) {
  console.error('Refusing smoke test: set SMOKE_DATABASE_URL to a separate database whose name ends in _test or _smoke.'); process.exit(1);
}
if (process.env.NODE_ENV === 'production') { console.error('Refusing to run smoke fixtures with NODE_ENV=production'); process.exit(1); }
process.env.DATABASE_URL = smokeUrl;
const prisma = new PrismaClient();
const port = Number(process.env.SMOKE_PORT || 4199);
const base = `http://127.0.0.1:${port}/api`;
const password = `Smoke-${randomBytes(9).toString('base64url')}1`;
const suffix = randomBytes(5).toString('hex');
const userIds = []; const courseIds = []; const batchIds = []; const enrollmentIds = []; const studentIds = []; const customerIds = [];
let child;
async function request(method, url, token, body) {
  const response = await fetch(`${base}${url}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await response.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}
async function main() {
  const hash = await bcrypt.hash(password, 12);
  const [admin, manager, agent] = await Promise.all(['ADMIN', 'MANAGER', 'AGENT'].map((role, index) => prisma.user.create({ data: { email: `smoke-${suffix}-${index}@test.local`, fullName: `Smoke ${role}`, role, passwordHash: hash } })));
  userIds.push(admin.id, manager.id, agent.id);
  const course = await prisma.course.create({ data: { slug: `smoke-${suffix}`, title: 'Smoke Course', shortTitle: 'Smoke', courseType: 'MECHANICS', tagline: 'Smoke test', summary: 'Temporary smoke fixture', description: ['Temporary'], focus: [], format: 'Onsite', note: 'Temporary', image: '/images/courses/mechanics.jpg', imageAlt: 'Temporary', price: 250, status: 'PUBLISHED' } });
  courseIds.push(course.id);
  const batch = await prisma.courseBatch.create({ data: { courseId: course.id, code: `SMK-${suffix}`, title: 'Smoke batch', capacity: 2, status: 'OPEN' } });
  batchIds.push(batch.id);
  child = spawn(process.execPath, ['dist/server.js'], { cwd: serverDir, env: { ...process.env, PORT: String(port), NODE_ENV: 'test' }, stdio: 'ignore' });
  let ready = false;
  for (let i = 0; i < 50; i++) { try { const health = await fetch(`${base}/health`); if (health.ok) { ready = true; break; } } catch {} await new Promise(resolve => setTimeout(resolve, 200)); }
  if (!ready) throw new Error('Smoke API did not become ready.');
  const login = async user => (await request('POST', '/auth/login', null, { email: user.email, password })).data?.accessToken;
  const adminToken = await login(admin); const managerToken = await login(manager); const agentToken = await login(agent);
  if (!adminToken || !managerToken || !agentToken) throw new Error('Smoke authentication failed.');
  const payload = { student: { fullName: 'Smoke Student', phone: `+1555${suffix}` }, studentNumber: `JTA-SMK-${suffix}`, courseId: course.id, batchId: batch.id, totalFee: 250, initialPayment: { amount: 50, method: 'CASH' } };
  const unauthorized = await request('POST', '/enrollments', null, payload);
  if (unauthorized.status !== 401) throw new Error(`Unauthenticated registration returned ${unauthorized.status}.`);
  const created = await request('POST', '/enrollments', managerToken, payload);
  if (created.status !== 201 || !created.data?.student?.studentNumber) throw new Error(`Student registration failed: ${created.status} ${JSON.stringify(created.data)}`);
  enrollmentIds.push(created.data.id); customerIds.push(created.data.customerId);
  if (created.data.student.studentNumber !== payload.studentNumber || Number(created.data.paidAmount) !== 50) throw new Error('Registration did not persist the student number or initial payment.');
  const duplicateNumber = await request('POST', '/enrollments', managerToken, { ...payload, student: { ...payload.student, phone: `${payload.student.phone}1` } });
  if (duplicateNumber.status !== 409) throw new Error(`Duplicate student number returned ${duplicateNumber.status}.`);
  const forbidden = await request('GET', '/students', agentToken);
  if (forbidden.status !== 403) throw new Error(`Agent student access returned ${forbidden.status}.`);
  const search = await request('GET', `/students?search=${encodeURIComponent(payload.studentNumber)}`, managerToken);
  if (search.status !== 200 || search.data?.total !== 1) throw new Error('Student search failed.');
  const student = search.data.items[0]; studentIds.push(student.id);
  const updated = await request('PATCH', `/students/${student.id}`, managerToken, { status: 'ACTIVE', address: 'Smoke address' });
  if (updated.status !== 200 || updated.data?.address !== 'Smoke address') throw new Error('Student update failed.');
  const legacyRoute = await request('GET', '/leads', adminToken);
  if (legacyRoute.status !== 404) throw new Error('Removed Leads API is still registered.');
  console.log('Smoke passed: auth, enrollment + initial payment, unique student number, student search/update, role access, and removed Leads API.');
}
async function cleanup() {
  if (child) child.kill();
  try {
    if (enrollmentIds.length) {
      const entries = await prisma.journalEntry.findMany({ where: { sourceId: { in: enrollmentIds } }, select: { id: true } });
      const ids = entries.map(row => row.id);
      if (ids.length) { await prisma.journalLine.deleteMany({ where: { entryId: { in: ids } } }); await prisma.journalEntry.deleteMany({ where: { id: { in: ids } } }); }
      const payments = await prisma.payment.findMany({ where: { enrollmentId: { in: enrollmentIds } }, select: { id: true } });
      if (payments.length) { const paymentEntries = await prisma.journalEntry.findMany({ where: { sourceId: { in: payments.map(row => row.id) } }, select: { id: true } }); const paymentEntryIds = paymentEntries.map(row => row.id); if (paymentEntryIds.length) { await prisma.journalLine.deleteMany({ where: { entryId: { in: paymentEntryIds } } }); await prisma.journalEntry.deleteMany({ where: { id: { in: paymentEntryIds } } }); } }
      await prisma.attendance.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await prisma.payment.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await prisma.student.deleteMany({ where: { enrollmentId: { in: enrollmentIds } } });
      await prisma.enrollment.deleteMany({ where: { id: { in: enrollmentIds } } });
      await prisma.notification.deleteMany({ where: { entityId: { in: enrollmentIds } } });
      await prisma.auditLog.deleteMany({ where: { entityId: { in: enrollmentIds } } });
    }
    if (studentIds.length) await prisma.student.deleteMany({ where: { id: { in: studentIds } } });
    if (customerIds.length) { await prisma.customerContact.deleteMany({ where: { customerId: { in: customerIds } } }); await prisma.customer.deleteMany({ where: { id: { in: customerIds } } }); }
    if (batchIds.length) await prisma.courseBatch.deleteMany({ where: { id: { in: batchIds } } });
    if (courseIds.length) await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  } finally { await prisma.$disconnect(); }
}
main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }).finally(cleanup);
