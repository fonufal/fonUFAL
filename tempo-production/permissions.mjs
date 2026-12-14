export async function can(db,u,capability,object='*'){
 if(u.admin)return true;
 return !!await db.prepare("SELECT 1 FROM calendar_delegates WHERE email=? AND capability=? AND (object_id=? OR object_id='*')").bind(u.email,capability,object).first();
}
export async function grants(db,u){return (await db.prepare('SELECT capability,object_id FROM calendar_delegates WHERE email=? ORDER BY capability,object_id').bind(u.email).all()).results}
export async function log(db,u,operation,id){await db.prepare('INSERT INTO calendar_audit(actor,operation,object_id) VALUES(?,?,?)').bind(u.email,operation,String(id)).run()}
