import type { SiteDeploymentOffer } from '../types.ts';

export const DEFAULT_SITE_OFFERS: SiteDeploymentOffer[] = [
  {
    id: 'OFFER-2026-101',
    workerPhone: '+919876543210',
    workerName: 'Rameshwar Yadav',
    trade: 'Mason (राजमिस्त्री)',
    employerName: 'Larsen & Metro Civic Works Ltd.',
    projectSite: 'Peenya Metro Corridor Phase III, Bengaluru',
    offeredDailyWage: 750,
    durationDays: 30,
    startDate: '2026-11-18',
    status: 'pending',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(),
  },
  {
    id: 'OFFER-2026-102',
    workerPhone: '+919822012345',
    workerName: 'Suresh Paswan',
    trade: 'Carpenter (बढ़ई / शटरिंग)',
    employerName: 'Deccan Infrastructure EPC',
    projectSite: 'Peenya Industrial Area, Bengaluru',
    offeredDailyWage: 800,
    durationDays: 45,
    startDate: '2026-11-20',
    status: 'accepted',
    createdAt: new Date(Date.now() - 1000 * 60 * 60 * 20).toISOString(),
  },
];
