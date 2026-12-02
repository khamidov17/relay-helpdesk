export const actor = { orgId: 'demo-studio', userId: 'demo-sam', role: 'owner' as const };
export const team = {
  orgName: 'Northstar Studio',
  members: [
    { id: actor.userId, name: 'Sam Rivera', role: 'owner' as const },
    { id: 'demo-leah', name: 'Leah Chen', role: 'agent' as const },
    { id: 'demo-miles', name: 'Miles Ford', role: 'viewer' as const },
  ],
};
export type DemoMessage = {
  id: string;
  authorType: 'customer' | 'agent';
  authorName: string;
  body: string;
  createdAt: string;
  files: { id: string; messageId: string; filename: string }[];
};
export type DemoTicket = {
  id: string;
  subject: string;
  customerName: string;
  customerEmail: string;
  channel: 'email' | 'chat';
  status: 'open' | 'pending' | 'closed';
  assigneeId: string | null;
  category: string;
  urgency: 'high' | 'normal' | 'urgent' | 'low';
  language: string;
  draft: string | null;
  updatedAt: string;
  thread: DemoMessage[];
};
const examples = [
  [
    'Maya Patel',
    'A second charge for my annual plan',
    'My bank shows two charges for the renewal. Could you check which invoice was paid?',
    'Billing',
    'high',
    'email',
    'Thanks for flagging the duplicate charge. Could you share the last four digits of the invoice number so I can check both payments?',
  ],
  [
    'Hugo Martins',
    'Can we change the delivery address?',
    'Our team moved offices yesterday. Is there still time to update our shipping address?',
    'Orders',
    'high',
    'chat',
    'I can check the shipping status. Please send your order number and the new address.',
  ],
  [
    'Jun Park',
    'Exporting the monthly report',
    'Where can I download our usage report as a spreadsheet?',
    'Product',
    'normal',
    'email',
    'You can export your report from the usage page. Which month do you need?',
  ],
  [
    'Rosa Silva',
    'Invitación al equipo',
    'Hola, el enlace de invitación ya ha caducado. ¿Me pueden enviar otro?',
    'Access',
    'normal',
    'chat',
    'Hola, Rosa. Puedo ayudarte a solicitar una nueva invitación. ¿Qué dirección de correo utilizaste?',
  ],
  [
    'Noah Brooks',
    'Sync stopped after reconnecting',
    'The integration was disconnected for a day. What should I do to resume sync?',
    'Integrations',
    'urgent',
    'email',
    'I can investigate the sync. Which integration did you reconnect, and when did the last successful sync finish?',
  ],
  [
    'Zoe Ellis',
    'Thanks for the onboarding call',
    'The setup went smoothly. You can close this request.',
    'Onboarding',
    'low',
    'chat',
    'Thanks for the update. I’m glad everything is working.',
  ],
  [
    'Theo Lane',
    'Question about yearly receipts',
    'Can my finance team receive a separate copy of each invoice?',
    'Billing',
    'normal',
    'email',
    'I can help with receipt delivery. Do you already have a billing contact on the account?',
  ],
  [
    'Aisha Rahman',
    'Changing notification preferences',
    'I would like fewer notification emails when my team is working.',
    'Product',
    'normal',
    'chat',
    'Which notifications would you like to keep receiving? I can point you to the right settings.',
  ],
  [
    'Evan Stone',
    'Missing tracking link',
    'Our package shipped this morning but the tracking link is blank.',
    'Orders',
    'normal',
    'email',
    'Thanks for letting me know. Could you send the order number from your confirmation?',
  ],
  [
    'Lina Wong',
    'Resetting my password',
    'My login reset link expired before I could open it.',
    'Access',
    'normal',
    'chat',
    'You can request a fresh link from the sign-in screen. Let me know if it still expires.',
  ],
  [
    'Nina Cohen',
    'Planning our next renewal',
    'When does our current subscription renew?',
    'Billing',
    'low',
    'email',
    'I can look up the renewal date. What is the billing email on the account?',
  ],
  [
    'Oliver Reed',
    'My workspace is ready',
    'All set, the workspace loads correctly now. Thank you!',
    'Onboarding',
    'low',
    'email',
    'Happy to help. Please reach out if you have another question.',
  ],
];
export function sampleTickets(): DemoTicket[] {
  return examples.map(([customerName, subject, body, category, urgency, channel, draft], i) => {
    const id = (0x91000000 + i).toString(16) + '-0000-4000-8000-000000000001';
    const updatedAt = new Date(Date.now() - (i + 1) * 8640000).toISOString();
    const customerEmail = customerName.toLowerCase().replaceAll(' ', '.') + '@example.org';
    return {
      id,
      subject,
      customerName,
      customerEmail,
      channel: channel as DemoTicket['channel'],
      status: i % 6 === 5 ? 'closed' : i % 3 === 2 ? 'pending' : 'open',
      assigneeId: i % 3 === 0 ? null : i % 3 === 1 ? actor.userId : 'demo-leah',
      category,
      urgency: urgency as DemoTicket['urgency'],
      language: i === 3 ? 'Spanish' : 'English',
      draft,
      updatedAt,
      thread: [
        {
          id: id + '-msg',
          authorType: 'customer',
          authorName: customerName,
          body,
          createdAt: updatedAt,
          files: [],
        },
      ],
    };
  });
}
