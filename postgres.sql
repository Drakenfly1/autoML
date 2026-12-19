CREATE SCHEMA IF NOT EXISTS nexora;
REVOKE ALL ON SCHEMA nexora FROM PUBLIC;
SET LOCAL search_path TO nexora, pg_catalog;
CREATE TABLE IF NOT EXISTS objects(name TEXT PRIMARY KEY,body BYTEA NOT NULL);
CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY,hash TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,email TEXT,expires DOUBLE PRECISION);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT,owner TEXT,active TEXT,key TEXT);
CREATE TABLE IF NOT EXISTS members(pid TEXT,email TEXT,role TEXT,PRIMARY KEY(pid,email));
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,pid TEXT,name TEXT,hash TEXT,profile TEXT, rowid BIGINT GENERATED ALWAYS AS IDENTITY);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,pid TEXT,dataset TEXT,config TEXT,state TEXT,step TEXT,n INTEGER,result TEXT,created DOUBLE PRECISION);
CREATE TABLE IF NOT EXISTS events(pid TEXT,job TEXT,ts DOUBLE PRECISION,ms DOUBLE PRECISION,bins TEXT,status INTEGER);
CREATE INDEX IF NOT EXISTS by_job ON events(job,ts);
CREATE TABLE IF NOT EXISTS audit(pid TEXT,email TEXT,action TEXT,ts DOUBLE PRECISION);
CREATE TABLE IF NOT EXISTS installation(id INTEGER PRIMARY KEY, signing_key BYTEA);
CREATE TABLE IF NOT EXISTS flow_log(jid TEXT,state TEXT,step TEXT,n INTEGER,ts DOUBLE PRECISION, rowid BIGINT GENERATED ALWAYS AS IDENTITY);
CREATE INDEX IF NOT EXISTS by_flow ON flow_log(jid,rowid);

CREATE INDEX IF NOT EXISTS files_project ON files(pid,rowid);
CREATE INDEX IF NOT EXISTS jobs_project ON jobs(pid,created);
CREATE INDEX IF NOT EXISTS audit_project ON audit(pid,ts);
CREATE OR REPLACE FUNCTION nexora.record_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path TO pg_catalog, nexora, pg_temp AS $$
BEGIN
  INSERT INTO nexora.flow_log(jid,state,step,n,ts)
  VALUES(NEW.id,NEW.state,NEW.step,NEW.n,
         CASE WHEN TG_OP='INSERT' THEN NEW.created ELSE extract(epoch FROM clock_timestamp()) END);
  RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER flow_update AFTER INSERT OR UPDATE OF step,state,n ON jobs
FOR EACH ROW EXECUTE FUNCTION nexora.record_transition();
REVOKE ALL ON ALL TABLES IN SCHEMA nexora FROM PUBLIC;
