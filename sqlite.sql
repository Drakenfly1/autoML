PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY,hash TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,email TEXT,expires REAL);
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT,owner TEXT,active TEXT,key TEXT);
 CREATE TABLE IF NOT EXISTS members(pid TEXT,email TEXT,role TEXT,PRIMARY KEY(pid,email));
 CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,pid TEXT,name TEXT,hash TEXT,profile TEXT);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,pid TEXT,dataset TEXT,config TEXT,state TEXT,step TEXT,n INTEGER,result TEXT,created REAL);
 CREATE TABLE IF NOT EXISTS events(pid TEXT,job TEXT,ts REAL,ms REAL,bins TEXT,status INTEGER);
 CREATE INDEX IF NOT EXISTS by_job ON events(job,ts);
 CREATE TABLE IF NOT EXISTS audit(pid TEXT,email TEXT,action TEXT,ts REAL);
 CREATE TABLE IF NOT EXISTS installation(id INTEGER PRIMARY KEY, signing_key BLOB);
 INSERT OR IGNORE INTO installation VALUES (1,randomblob(32));
 CREATE TABLE IF NOT EXISTS flow_log(jid TEXT,state TEXT,step TEXT,n INTEGER,ts REAL);
 CREATE INDEX IF NOT EXISTS by_flow ON flow_log(jid);
 CREATE TRIGGER IF NOT EXISTS flow_created AFTER INSERT ON jobs BEGIN
   INSERT INTO flow_log VALUES (NEW.id,NEW.state,NEW.step,NEW.n,NEW.created);
 END;
 CREATE TRIGGER IF NOT EXISTS flow_changed AFTER UPDATE OF step,state,n ON jobs BEGIN
   INSERT INTO flow_log VALUES (NEW.id,NEW.state,NEW.step,NEW.n,(julianday('now')-2440587.5)*86400);
 END;
 UPDATE jobs SET state='failed',step='Serveur redémarré' WHERE state IN ('queued','running');
