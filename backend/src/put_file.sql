INSERT INTO files(id,parent,name,size,data,seen) VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET data=coalesce(excluded.data,files.data),seen=excluded.seen
      WHERE files.parent=excluded.parent AND files.name=excluded.name AND files.size=excluded.size AND files.seen<>excluded.seen;
