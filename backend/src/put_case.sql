INSERT INTO cases(id,source,number,subject,customer,mailbox,label,stamp,original,seen)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      subject=excluded.subject,customer=excluded.customer,label=excluded.label,original=excluded.original,
      stamp=max(cases.stamp,excluded.stamp),seen=excluded.seen
      WHERE cases.mailbox=excluded.mailbox AND cases.number=excluded.number AND cases.customer=excluded.customer AND cases.seen<>excluded.seen;
