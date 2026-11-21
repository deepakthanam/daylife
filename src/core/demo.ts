/**
 * Clearly labelled demonstration dataset (every record has demo: true and a "demo" tag, and the UI shows a
 * DEMO badge). It never pretends to come from Google services. Reset removes only demo records.
 */
import { createRecord, link, listRecords, isLocked } from '../data/repository';
import { scheduleReminderAlarm } from './actions';
import { ymd } from './deterministic';
import { deleteDemoData } from './privacy';

const day = (n: number) => ymd(new Date(Date.now() + n * 86_400_000));
const at = (n: number, h: number, m = 0) => {
  const d = new Date(Date.now() + n * 86_400_000);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

export async function hasDemoData(): Promise<boolean> {
  return (await listRecords()).some((r) => !isLocked(r) && r.demo);
}

export async function loadDemoData(): Promise<void> {
  if (await hasDemoData()) return;
  const demo = { demo: true, tags: ['demo'], source: { type: 'demo' as const } };

  const car = await createRecord({ ...demo, kind: 'asset', title: 'Family car — Skoda Octavia', data: { category: 'vehicle', make: 'Skoda', model: 'Octavia 1.5 TSI', purchaseDate: day(-640), price: 24500, currency: 'GBP', serviceHistory: [{ date: day(-200), note: 'Annual service, brake pads replaced' }], insuranceUntil: day(19), nextServiceDue: day(48) } });
  const policy = await createRecord({ ...demo, kind: 'document', title: 'Car insurance policy', data: { category: 'insurance', docType: 'Motor insurance policy', issuer: 'Demo Mutual Insurance', issueDate: day(-346), expiryDate: day(19), referenceNumber: 'DMI-0000-DEMO', amount: 612, currency: 'GBP' } });
  await link(policy.id, car.id, 'insurance_of_asset');
  const rem = await createRecord({ ...demo, kind: 'reminder', title: 'Compare car insurance quotes before renewal', data: { remindAt: at(12, 9), status: 'scheduled' } });
  await link(rem.id, policy.id, 'reminder_for');
  await scheduleReminderAlarm(rem);

  const electricity = await createRecord({ ...demo, kind: 'subscription', title: 'Electricity — Demo Energy', data: { provider: 'Demo Energy', category: 'electricity', amount: 96.4, currency: 'GBP', cycle: 'monthly', nextRenewal: day(3), active: true } });
  const bill = await createRecord({ ...demo, kind: 'bill', title: 'Electricity bill — November', data: { provider: 'Demo Energy', category: 'electricity', amount: 104.2, currency: 'GBP', dueDate: day(3), status: 'pending', recurrence: 'monthly', paymentUrl: 'https://example.com/pay' } });
  await link(bill.id, electricity.id, 'bill_of_subscription');
  await createRecord({ ...demo, kind: 'bill', title: 'Electricity bill — October', data: { provider: 'Demo Energy', category: 'electricity', amount: 88.9, currency: 'GBP', dueDate: day(-27), status: 'paid', paidOn: day(-29), recurrence: 'monthly' } });
  await createRecord({ ...demo, kind: 'subscription', title: 'Streaming — DemoFlix Standard', data: { provider: 'DemoFlix', category: 'streaming', amount: 10.99, currency: 'GBP', cycle: 'monthly', nextRenewal: day(9), active: true } });
  await createRecord({ ...demo, kind: 'bill', title: 'Broadband — Demo Fibre', data: { provider: 'Demo Fibre', category: 'internet', amount: 32, currency: 'GBP', dueDate: day(11), status: 'pending', recurrence: 'monthly' } });

  const laptop = await createRecord({ ...demo, kind: 'asset', title: 'Laptop — ThinkPad X1 Carbon', data: { category: 'electronics', make: 'Lenovo', model: 'ThinkPad X1 Carbon Gen 12', purchaseDate: day(-300), price: 1649, currency: 'GBP', serialNumber: 'DEMO-SN-0001', warrantyUntil: day(65), serviceHistory: [] } });
  const purchase = await createRecord({ ...demo, kind: 'purchase', title: 'ThinkPad X1 Carbon order', data: { merchant: 'Demo Electronics Store', amount: 1649, currency: 'GBP', date: day(-300), orderRef: 'ORD-DEMO-7781' } });
  const invoice = await createRecord({ ...demo, kind: 'document', title: 'Laptop purchase invoice', data: { category: 'receipts', docType: 'Invoice', issuer: 'Demo Electronics Store', issueDate: day(-300), amount: 1649, currency: 'GBP', referenceNumber: 'INV-DEMO-7781' } });
  await link(purchase.id, laptop.id, 'purchase_created_asset');
  await link(invoice.id, laptop.id, 'document_of_asset');
  await link(invoice.id, laptop.id, 'warranty_of_asset');

  await createRecord({ ...demo, kind: 'document', title: 'Home tenancy agreement', data: { category: 'property', docType: 'Tenancy agreement', issuer: 'Demo Lettings', issueDate: day(-400), expiryDate: day(330), notes: 'Original signed copy in the blue folder, top drawer.' } });

  await createRecord({ ...demo, kind: 'event', title: 'Dentist check-up', data: { startAt: at(2, 10, 30), endAt: at(2, 11), location: 'Demo Dental Clinic' } });
  await createRecord({ ...demo, kind: 'event', title: 'Parents’ evening', data: { startAt: at(5, 18), endAt: at(5, 19), location: 'School hall' } });

  await createRecord({ ...demo, kind: 'task', title: 'Submit expense claim', dueAt: day(0), data: { status: 'open', priority: 'high', recurrence: 'none', category: 'work' } });
  await createRecord({ ...demo, kind: 'task', title: 'Book car service', dueAt: day(6), data: { status: 'open', priority: 'normal', recurrence: 'none', category: 'vehicle' } });
  await createRecord({ ...demo, kind: 'task', title: 'Water the plants', dueAt: day(1), data: { status: 'open', priority: 'low', recurrence: 'weekly', category: 'home' } });

  await createRecord({ ...demo, kind: 'saved', title: 'Noise-cancelling headphones — Model A', data: { subtype: 'product', status: 'shortlisted', url: 'https://example.com/headphones-a', product: { name: 'Demo Audio QuietOne', brand: 'Demo Audio', price: 279, currency: 'GBP', merchant: 'example.com', specs: ['30h battery', 'ANC', 'USB-C'], warranty: '2 years' } } });
  await createRecord({ ...demo, kind: 'saved', title: 'Noise-cancelling headphones — Model B', data: { subtype: 'product', status: 'shortlisted', url: 'https://example.com/headphones-b', product: { name: 'Demo Sound Pro 5', brand: 'Demo Sound', price: 329, currency: 'GBP', merchant: 'example.com', specs: ['40h battery', 'ANC', 'Multipoint'], warranty: '1 year' } } });
  await createRecord({ ...demo, kind: 'saved', title: 'How compound interest really works', data: { subtype: 'article', status: 'unread', url: 'https://example.com/compound-interest', topic: 'Personal finance', summary: 'Explains compounding frequency, the rule of 72, and why starting early matters more than rate.' } });
  await createRecord({ ...demo, kind: 'goal', title: 'Finish an introductory TypeScript course', data: { target: '12 lessons by end of month', progress: 42 } });
}

export const resetDemoData = deleteDemoData;
