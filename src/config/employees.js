// The 8 AI employees of OpenSign Studio, as defined in the agency plan.
// `kit` is the ai-employees repository kit each one is built from.

export const EMPLOYEES = [
  {
    id: 'mara',
    name: 'Mara',
    title: 'Project Manager (Chief of Staff)',
    kit: 'chief-of-staff',
    kpis: ['Ledger matches dashboard', 'Daily brief sent by 08:00', 'Blocked tasks cleared within 24 h'],
  },
  {
    id: 'andris',
    name: 'Andris',
    title: 'Lead Scout',
    kit: 'gtm-engineer',
    kpis: ['Qualified leads per day', 'Share of leads with a contact', 'Duplicate rate'],
  },
  {
    id: 'elina',
    name: 'Elina',
    title: 'Outreach and Content Writer',
    kit: 'sales-employee',
    kpis: ['Drafts per day', 'Boss approval rate', 'Posts published'],
  },
  {
    id: 'janis',
    name: 'Janis',
    title: 'Sales and Intake',
    kit: 'sales-employee',
    kpis: ['Replies handled within 24 h', 'Briefs written', 'Deals won'],
  },
  {
    id: 'liva',
    name: 'Liva',
    title: 'Brand Designer',
    kit: 'social-media-employee',
    kpis: ['Brand kits delivered', 'First-option approval rate'],
  },
  {
    id: 'arturs',
    name: 'Arturs',
    title: 'Web Builder',
    kit: 'web-dev-employee',
    kpis: ['Demos per week', 'Days from brief to demo', 'Revision rounds'],
  },
  {
    id: 'rita',
    name: 'Rita',
    title: 'Chatbot Engineer',
    kit: 'customer-satisfaction-employee',
    kpis: ['Test questions answered correctly', 'Bookings taken', 'Chats escalated'],
  },
  {
    id: 'oskars',
    name: 'Oskars',
    title: 'Site Care Auditor',
    kit: 'seo-employee',
    kpis: ['Sites audited per month', 'Issues fixed', 'Review replies drafted'],
  },
];

export function findEmployee(nameOrId) {
  const key = String(nameOrId ?? '').trim().toLowerCase();
  return EMPLOYEES.find((e) => e.id === key || e.name.toLowerCase() === key) ?? null;
}
