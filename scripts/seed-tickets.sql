WITH people AS (
  SELECT ARRAY['Eva Morales','Jin Park','Nadia Hassan','Ren Tanaka','Marcus Bell','Lucía García','Mila Novak','Omar Aziz','Lina Chen','Amir Khan','Priya Shah','Jonas Weber','Sofia Costa','Aisha Yusuf','Diego Ruiz','Elena Rossi','Noah Blake','Ira Singh','Mateo Cruz'] AS names
), scenarios AS (
  SELECT * FROM (VALUES
    (0, 'Duplicate charge on my invoice', 'billing', 'high', 'en', 'My statement shows two charges for the same invoice. Could you check which one should be refunded?', 'Thanks for flagging this. Could you share the invoice number so I can check both charges?'),
    (1, 'Unable to export a project', 'technical', 'high', 'en', 'The export stopped halfway through twice this morning. Other projects still export correctly.', 'Could you share the project name and the export format you selected?'),
    (2, 'Cambio de dirección de envío', 'shipping', 'normal', 'es', 'Hice un pedido ayer y necesito cambiar la dirección de entrega. ¿Todavía es posible?', '¿Podrías enviarnos el número del pedido para revisar el estado del envío?'),
    (3, 'New teammate cannot accept invitation', 'account', 'normal', 'en', 'Our new teammate gets a message saying the invitation expired, even with a fresh link.', 'Could you confirm the email address on the invitation and when you last sent it?'),
    (4, 'Question about annual renewal', 'billing', 'low', 'en', 'Can you tell us when our plan will renew? We need the date for our annual budget.', 'Happy to check. Could you share the account email for the subscription?'),
    (5, 'Suivi de ma commande', 'shipping', 'normal', 'fr', 'Le suivi de ma commande ne change plus depuis mardi. Avez-vous une estimation de livraison ?', 'Pouvez-vous nous transmettre votre numéro de commande afin que nous vérifiions le suivi ?'),
    (6, 'Dashboard unavailable during shift', 'incident', 'urgent', 'en', 'Our whole team sees a blank dashboard. We cannot process requests during our shift.', 'I understand the team is blocked. Could you share when this started and which browsers are affected?'),
    (7, 'How do I enable weekly reports?', 'how-to', 'low', 'en', 'I would like a weekly report for our leads. Where can I configure delivery?', 'Could you tell me which metrics and recipients you want in your weekly report?')
  ) AS s(slot,subject,category,urgency,language,body,draft)
), rows_to_seed AS (
  SELECT n, names[1+((n-1)%array_length(names,1))] AS name, s.*,
    ('00000000-2000-4000-8000-' || lpad(n::text,12,'0'))::uuid AS ticket_id,
    now() - (n-1) * interval '5 minutes' AS event_time
  FROM generate_series(1,$1::integer) AS n JOIN scenarios s ON s.slot=(n-1)%8 CROSS JOIN people
), inserted AS (
  INSERT INTO tickets(id,org_id,subject,customer_name,customer_email,channel,status,assignee_id,category,urgency,language,draft,created_at,updated_at)
  SELECT ticket_id,$2::uuid,subject,name,'customer' || n || '@example.test',
    CASE WHEN n%3=0 THEN 'chat' ELSE 'email' END::ticket_channel,
    CASE n%7 WHEN 0 THEN 'closed' WHEN 3 THEN 'pending' ELSE 'open' END::ticket_status,
    CASE WHEN n%4=0 THEN $3::uuid ELSE NULL END,
    category,urgency::urgency_level,language,draft,event_time,event_time
  FROM rows_to_seed ON CONFLICT(id) DO NOTHING RETURNING id
)
INSERT INTO messages(org_id,ticket_id,author_type,author_name,body,created_at)
SELECT $2::uuid,ticket_id,'customer',name,body,event_time
FROM rows_to_seed JOIN inserted ON inserted.id=ticket_id;
