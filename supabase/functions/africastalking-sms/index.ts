import { handleSendSms } from '../send-sms/index.ts';

// Keep legacy stub route forwarding to send-sms handler without duplicating logic
Deno.serve(handleSendSms);
