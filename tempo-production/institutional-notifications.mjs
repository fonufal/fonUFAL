import { drainNotificationOutbox } from "./notification-outbox.mjs";

/**
 * A private service binding, not a network URL or a browser-facing endpoint.
 * An approved institutional adapter must retain the provided idempotency key for >=24h.
 * Production remains closed unless explicitly configured; never fall back to a vendor.
 */
export function institutionalTransport(env){
  if(env.TEMPO_MAILER_IDEMPOTENT!=="true"||typeof env.TEMPO_MAILER?.fetch!=="function")
    throw Error("Adaptador de e-mail institucional não homologado.");
  return {supportsIdempotency:true,async send(message,{signal}){
    const response=await env.TEMPO_MAILER.fetch(new Request("https://tempo-mailer.internal/send",{
      method:"POST",redirect:"error",signal,
      headers:{"Content-Type":"application/json","Idempotency-Key":message.idempotencyKey},
      body:JSON.stringify(message)
    }));
    if(!response.ok)throw Error("Entrega institucional não confirmada.");
    const proof=await response.json();
    if(proof.accepted!==true||proof.idempotencyKey!==message.idempotencyKey)
      throw Error("Confirmação de entrega incompatível.");
  }};
}
export function runScheduledNotifications(env, now=Date.now){
  const mode=env.TEMPO_EMAIL_MODE;
  if(mode!=="dry-run"&&mode!=="live")return drainNotificationOutbox({mode:"off"});
  if(mode==="dry-run")return drainNotificationOutbox({db:env.DB,mode,now});
  return drainNotificationOutbox({
    db:env.DB,mode,now,appOrigin:env.APP_ORIGIN,
    adminEmail:env.TEMPO_NOTIFICATION_ADMIN,adminEmails:env.ADMIN_EMAILS,
    testEmails:env.TEMPO_TEST_EMAILS,
    enrollmentOpen:env.TEMPO_ENROLLMENT_OPEN==="true",
    // Delay validating the private transport until after the database kill switch.
    get transport(){return institutionalTransport(env);}
  });
}
