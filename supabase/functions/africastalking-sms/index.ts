import { corsHeaders } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  return new Response(
    JSON.stringify({ message: 'Africa\'s Talking SMS endpoint scaffolded for Phase 3' }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
});
