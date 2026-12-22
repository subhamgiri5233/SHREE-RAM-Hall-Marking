import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import {
  ALL_PERMISSIONS,
  DEFAULT_EMPLOYEE_PERMISSIONS,
  USER_ROLES,
} from '@shree-ram/shared';
import { connectDatabase, disconnectDatabase } from './database/connection.js';
import { UserModel } from './database/models/index.js';
import { hashPassword } from './utils/crypto.js';
import { createApp } from './app.js';

let replSet: MongoMemoryReplSet;
let app: ReturnType<typeof createApp>;
let ownerToken = '';
let employeeToken = '';
let categoryId = '';
let hmServiceId = '';
let cardServiceId = '';
let customerId = '';
let receiptId = '';

describe('SHREE RAM HALL MARKING API Integration Tests', () => {
  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectDatabase(replSet.getUri());
    app = createApp();

    await UserModel.create({
      name: 'Shop Owner',
      username: 'owner',
      email: 'owner@example.test',
      passwordHash: await hashPassword('OwnerSecurePass!123'),
      role: USER_ROLES.OWNER,
      permissions: ALL_PERMISSIONS,
      isActive: true,
    });
    await UserModel.create({
      name: 'Staff Member',
      username: 'staff1',
      email: 'staff1@example.test',
      passwordHash: await hashPassword('StaffSecurePass!123'),
      role: USER_ROLES.EMPLOYEE,
      permissions: DEFAULT_EMPLOYEE_PERMISSIONS,
      isActive: true,
    });
  }, 60000);

  afterAll(async () => {
    await disconnectDatabase();
    if (replSet) await replSet.stop();
  });

  it('authenticates owner and employee securely and blocks invalid credentials', async () => {
    const bad = await request(app).post('/api/v1/auth/login').send({
      usernameOrEmail: 'owner',
      password: 'WrongPassword123',
    });
    expect(bad.status).toBe(401);
    expect(bad.body.message).toBe('Invalid username or password.');

    const ownerLogin = await request(app).post('/api/v1/auth/login').send({
      usernameOrEmail: 'owner',
      password: 'OwnerSecurePass!123',
    });
    expect(ownerLogin.status).toBe(200);
    ownerToken = ownerLogin.body.data.accessToken;
    expect(ownerToken).toBeTruthy();

    const staffLogin = await request(app).post('/api/v1/auth/login').send({
      usernameOrEmail: 'staff1',
      password: 'StaffSecurePass!123',
    });
    expect(staffLogin.status).toBe(200);
    employeeToken = staffLogin.body.data.accessToken;
  });

  it('enforces granular RBAC on categories and services', async () => {
    const denied = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ name: 'Unauthorized Cat', code: 'UNAUTH' });
    expect(denied.status).toBe(403);

    const catRes = await request(app)
      .post('/api/v1/categories')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Hallmarking', code: 'HM', color: '#0F172A' });
    expect(catRes.status).toBe(201);
    categoryId = catRes.body.data.id;

    const hmRes = await request(app)
      .post('/api/v1/services')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'HM',
        code: 'HM',
        categoryId,
        priceInPaise: 10000,
        billingUnit: 'Piece',
      });
    expect(hmRes.status).toBe(201);
    hmServiceId = hmRes.body.data.id;

    const cardRes = await request(app)
      .post('/api/v1/services')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'CARD',
        code: 'CARD',
        categoryId,
        priceInPaise: 8000,
        billingUnit: 'Card',
      });
    expect(cardRes.status).toBe(201);
    cardServiceId = cardRes.body.data.id;
  });

  it('creates customer, finalized receipt with server-verified totals, and handles partial payment & overpayment guard', async () => {
    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ name: 'BJ Jewellers', phone: '9876543210', address: 'Main Bazaar' });
    expect(custRes.status).toBe(201);
    customerId = custRes.body.data.id;

    // Reference receipt: HM x 2 (₹200) + CARD x 2 (₹160) = ₹360.00 (36000 paise)
    const rcptRes = await request(app)
      .post('/api/v1/receipts')
      .set('Authorization', `Bearer ${employeeToken}`)
      .set('Idempotency-Key', 'idem-receipt-test-0001')
      .send({
        customerId,
        items: [
          { serviceId: hmServiceId, quantity: 2 },
          { serviceId: cardServiceId, quantity: 2 },
        ],
        payments: [],
      });
    expect(rcptRes.status).toBe(201);
    expect(rcptRes.body.data.receiptNumber).toMatch(/^REC\d{4}-0001$/);
    expect(rcptRes.body.data.grandTotalInPaise).toBe(36000);
    expect(rcptRes.body.data.dueAmountInPaise).toBe(36000);
    expect(rcptRes.body.data.paymentStatus).toBe('UNPAID');
    receiptId = rcptRes.body.data.id;

    // Idempotent replay returns same receipt without creating duplicate
    const replay = await request(app)
      .post('/api/v1/receipts')
      .set('Authorization', `Bearer ${employeeToken}`)
      .set('Idempotency-Key', 'idem-receipt-test-0001')
      .send({
        customerId,
        items: [
          { serviceId: hmServiceId, quantity: 2 },
          { serviceId: cardServiceId, quantity: 2 },
        ],
      });
    expect(replay.status).toBe(200);
    expect(replay.body.data.id).toBe(receiptId);

    // Block overpayment
    const overpay = await request(app)
      .post(`/api/v1/receipts/${receiptId}/payments`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ amountInPaise: 50000, paymentMethod: 'CASH' });
    expect(overpay.status).toBe(409);

    // Record partial payment ₹160
    const pay1 = await request(app)
      .post(`/api/v1/receipts/${receiptId}/payments`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ amountInPaise: 16000, paymentMethod: 'UPI', transactionReference: 'UPI123' });
    expect(pay1.status).toBe(201);

    const check = await request(app)
      .get(`/api/v1/receipts/${receiptId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(check.body.data.paidAmountInPaise).toBe(16000);
    expect(check.body.data.dueAmountInPaise).toBe(20000);
    expect(check.body.data.paymentStatus).toBe('PARTIALLY_PAID');

    // Void blocked when receipt has payments
    const voidBlocked = await request(app)
      .post(`/api/v1/receipts/${receiptId}/void`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ reason: 'Testing void guard with payment' });
    expect(voidBlocked.status).toBe(409);

    // Dashboard KPIs reflect real DB totals accurately
    const dash = await request(app)
      .get('/api/v1/dashboard/summary?period=ALL_TIME')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.data.totalSalesInPaise).toBe(36000);
    expect(dash.body.data.totalReceivedInPaise).toBe(16000);
    expect(dash.body.data.totalOutstandingDuesInPaise).toBe(20000);
    expect(dash.body.data.collectionPercentage).toBeCloseTo(44.44, 1);
  });

  it('prevents employee from overriding service prices', async () => {
    const res = await request(app)
      .post('/api/v1/receipts')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        walkInCustomer: { name: 'Walk-in' },
        items: [
          {
            serviceId: hmServiceId,
            quantity: 1,
            overridePriceInPaise: 1000,
            priceOverrideReason: 'Unauthorized discount attempt',
          },
        ],
      });
    expect(res.status).toBe(403);
  });
});
