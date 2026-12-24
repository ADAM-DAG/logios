INSERT INTO messages(id,parent,kind,sender,stamp,text,mid,seen) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,sender=excluded.sender,text=excluded.text,mid=excluded.mid,stamp=excluded.stamp,seen=excluded.seen
      WHERE messages.parent=excluded.parent AND messages.seen<>excluded.seen;
