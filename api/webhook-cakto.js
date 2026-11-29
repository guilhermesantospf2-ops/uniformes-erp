// ============================================================================
// TEXFY ERP TÊXTIL — WEBHOOK SERVERLESS CAKTO (VERCEL FUNCTION)
// Rota: POST /api/webhook-cakto
// ============================================================================

module.exports = async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    return res.status(200).json({
      status: 'online',
      gateway: 'Cakto (Checkout de Alta Conversão)',
      service: 'Texfy ERP Têxtil Webhook Handler',
      timestamp: new Date().toISOString()
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    let payload = req.body || {};
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch (parseErr) {
        payload = {};
      }
    }

    // Blindagem de Segurança: Validação obrigatória de Assinatura / Token Secreto Cakto
    const crypto = require('crypto');
    const secretEsperado = String(process.env.CAKTO_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET || '').trim();
    const secretRecebido = String(payload.secret || req.headers['x-cakto-secret'] || req.headers['x-webhook-secret'] || (req.query && req.query.secret) || '').trim();
    const bufEsperado = Buffer.from(secretEsperado, 'utf8');
    const bufRecebido = Buffer.from(secretRecebido, 'utf8');
    const secretValido = Boolean(secretEsperado) &&
      bufEsperado.length === bufRecebido.length &&
      crypto.timingSafeEqual(bufEsperado, bufRecebido);
    if (!secretValido) {
      console.warn('[Cakto Webhook] Requisição rejeitada: token secreto ausente ou inválido.');
      return res.status(401).json({ error: 'Unauthorized: Invalid or missing webhook secret' });
    }

    console.log('[Cakto Webhook] Evento recebido:', JSON.stringify(payload, null, 2));

    const status = (payload.status || (payload.data && payload.data.status) || '').toUpperCase();
    const eventName = (payload.event || '').toUpperCase();
    const isPaid = status === 'PAID' || status === 'APPROVED' || status === 'COMPLETED' ||
                   eventName === 'PURCHASE_APPROVED' || eventName === 'SUBSCRIPTION_CREATED' || eventName === 'SUBSCRIPTION_RENEWED';

    const orderId = payload.id || (payload.data && payload.data.id) || payload.order_id;
    const valor = Number(payload.amount || (payload.data && payload.data.amount) || payload.price || 0);
    const customer = payload.customer || (payload.data && payload.data.customer) || {};
    const email = (customer.email || payload.email || '').trim().toLowerCase();
    const nome = customer.name || payload.name || '';
    const phone = customer.phone || customer.cellphone || '';

    // Blindagem: rejeita payloads forjados sem ID real de transação, sem e-mail válido ou não aprovados
    if (!orderId || !email || !email.includes('@') || !isPaid || valor < 10) {
      return res.status(400).json({ error: 'Invalid or unapproved payment payload' });
    }

    // Gera um token criptograficamente seguro e aleatório para a ativação do cliente
    const randomHex = crypto.randomBytes(8).toString('hex');
    const token = 'texfy_' + randomHex;

    // Calcula 30 dias de acesso padrão (ou 365 se for anual acima de R$ 500)
    const diasAcesso = valor >= 500 ? 365 : 30;
    const dataVencimento = new Date();
    dataVencimento.setDate(dataVencimento.getDate() + diasAcesso);

    const registro = {
      token: token,
      order_nsu: String(orderId),
      gateway: 'cakto',
      email: email,
      nome_cliente: nome,
      telefone: phone,
      valor: valor,
      plano: diasAcesso === 365 ? 'anual' : 'mensal',
      dias_acesso: diasAcesso,
      data_vencimento: dataVencimento.toISOString(),
      status: isPaid ? 'aprovado' : 'processando',
      usado: false,
      criado_em: new Date().toISOString()
    };

    console.log('[Cakto Webhook] Registro preparado:', registro);

    // Persistir no Supabase (usando chaves seguras do ambiente Vercel)
    const supabaseUrl = process.env.SUPABASE_URL || 'https://nrhygqygcfjyniogjegq.supabase.co';
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';

    if (supabaseUrl && supabaseKey) {
      try {
        const fetch = global.fetch || require('node-fetch');
        const cleanEmail = (email || '').toLowerCase().trim();
        const modernHash = crypto.createHash('sha256').update('tenant_texfy_' + cleanEmail).digest('hex').substring(0, 24);
        const modernTenantId = 'tenant_' + modernHash;
        const legacyHash = crypto.createHash('sha256').update('tenant_bravvi_' + cleanEmail).digest('hex').substring(0, 24);
        const legacyTenantId = 'tenant_' + legacyHash;
        const authHeaders = {
          'Content-Type': 'application/json',
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`
        };

        // Busca tenant existente por tenant_id moderno, legado ou empresa->>email antes de gravar
        let existingRow = null;
        const lookupUrls = [
          `${supabaseUrl}/rest/v1/erp_tenants?tenant_id=eq.${encodeURIComponent(modernTenantId)}&select=tenant_id,empresa`,
          `${supabaseUrl}/rest/v1/erp_tenants?tenant_id=eq.${encodeURIComponent(legacyTenantId)}&select=tenant_id,empresa`,
          `${supabaseUrl}/rest/v1/erp_tenants?empresa->>email=eq.${encodeURIComponent(cleanEmail)}&select=tenant_id,empresa`
        ];
        for (const lookupUrl of lookupUrls) {
          const lookupRes = await fetch(lookupUrl, { headers: authHeaders });
          if (lookupRes.ok) {
            const rows = await lookupRes.json().catch(() => []);
            if (Array.isArray(rows) && rows.length > 0 && rows[0].tenant_id) {
              existingRow = rows[0];
              break;
            }
          }
        }

        let targetTenantId = modernTenantId;
        const planoAtual = diasAcesso === 365 ? 'anual' : 'mensal';
        const statusAssinaturaAtual = isPaid ? 'ativa' : 'pendente';

        if (existingRow) {
          // Renovação / Recompra: faz apenas PATCH preservando 100% do db, empresa e auth.hash existentes
          targetTenantId = existingRow.tenant_id;
          const empresaAtualizada = {
            ...(existingRow.empresa || {}),
            plano: planoAtual,
            statusAssinatura: statusAssinaturaAtual,
            dataVencimento: dataVencimento.toISOString(),
            gateway: 'cakto',
            bloqueadoManual: false
          };

          await fetch(`${supabaseUrl}/rest/v1/erp_tenants?tenant_id=eq.${encodeURIComponent(targetTenantId)}`, {
            method: 'PATCH',
            headers: authHeaders,
            body: JSON.stringify({
              empresa: empresaAtualizada,
              ultima_atualizacao_ms: Date.now(),
              updated_at: new Date().toISOString()
            })
          });
        } else {
          // Cliente novo: cria registro inicial sem merge-duplicates para impedir overwrite em corrida
          const empNova = {
            razaoSocial: nome || 'Minha Confecção',
            nomeFantasia: nome || 'Minha Confecção',
            email: cleanEmail,
            telefone: phone,
            plano: planoAtual,
            statusAssinatura: statusAssinaturaAtual,
            dataVencimento: dataVencimento.toISOString(),
            gateway: 'cakto',
            auth: {
              email: cleanEmail,
              nomeResponsavel: nome || 'Administrador',
              whatsapp: phone,
              precisaTrocarSenha: true
            }
          };

          await fetch(`${supabaseUrl}/rest/v1/erp_tenants`, {
            method: 'POST',
            headers: {
              ...authHeaders,
              'Prefer': 'return=minimal'
            },
            body: JSON.stringify({
              tenant_id: targetTenantId,
              empresa: empNova,
              db: { pedidos: [] },
              ultima_atualizacao_ms: Date.now(),
              updated_at: new Date().toISOString()
            })
          });
        }

        // 2. Grava o token em erp_tokens
        try {
          await fetch(`${supabaseUrl}/rest/v1/erp_tokens`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': supabaseKey,
              'Authorization': `Bearer ${supabaseKey}`,
              'Prefer': 'resolution=merge-duplicates'
            },
            body: JSON.stringify({ ...registro, tenant_id: targetTenantId })
          });
        } catch(eTok) {}

        // 3. Grava ou atualiza a assinatura ativa
        try {
          await fetch(`${supabaseUrl}/rest/v1/erp_subscriptions`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'apikey': supabaseKey,
              'Authorization': `Bearer ${supabaseKey}`,
              'Prefer': 'resolution=merge-duplicates'
            },
            body: JSON.stringify({
              tenant_id: targetTenantId,
              email: cleanEmail,
              whatsapp: phone,
              plano: planoAtual,
              status: statusAssinaturaAtual,
              valor: valor,
              data_inicio: new Date().toISOString(),
              data_vencimento: dataVencimento.toISOString(),
              gateway: 'cakto',
              order_nsu: String(orderId)
            })
          });
        } catch(eSub) {}

        console.log('[Cakto Webhook] Salvo com sucesso no Supabase (tokens + subscriptions)!');

        // 3. Disparo automático de e-mail com senha temporária via Resend (se RESEND_API_KEY estiver configurado)
        if (process.env.RESEND_API_KEY && isPaid && cleanEmail) {
          try {
            await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.RESEND_API_KEY}`
              },
              body: JSON.stringify({
                from: process.env.EMAIL_FROM || 'Texfy ERP Têxtil <onboarding@resend.dev>',
                to: [cleanEmail],
                subject: 'Seu acesso ao Texfy ERP Têxtil foi liberado! 🎉',
                html: `
                  <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
                    <h2 style="color: #032b35; margin-bottom: 8px;">Bem-vindo ao Texfy ERP Têxtil! 🎉</h2>
                    <p style="font-size: 14px; color: #334155; line-height: 1.5;">
                      Olá, <strong>${nome || 'Gestor'}</strong>! O seu pagamento foi confirmado com sucesso.
                    </p>
                    <div style="background: #f0fdfa; border: 1.5px dashed #0d9488; border-radius: 8px; padding: 16px; margin: 20px 0;">
                      <p style="margin: 0 0 8px 0; font-size: 12px; font-weight: bold; color: #0f766e; text-transform: uppercase;">Suas Credenciais de Primeiro Acesso:</p>
                      <p style="margin: 4px 0; font-size: 14px; color: #0f172a;"><strong>E-mail de login:</strong> ${cleanEmail}</p>
                      <p style="margin: 4px 0; font-size: 14px; color: #0f172a;"><strong>Senha Temporária:</strong> <span style="font-family: monospace; font-size: 16px; font-weight: bold; color: #0d9488;">Texfy@2026</span></p>
                    </div>
                    <p style="font-size: 13.5px; color: #475569; line-height: 1.5;">
                      No seu primeiro login, você dará o nome oficial à sua confecção e definirá a sua <strong>senha pessoal definitiva</strong>.
                    </p>
                    <div style="text-align: center; margin: 26px 0;">
                      <a href="https://uniformes-erp.vercel.app?email=${encodeURIComponent(cleanEmail)}" style="background: #0d9488; color: #ffffff; padding: 13px 26px; text-decoration: none; border-radius: 9999px; font-weight: bold; font-size: 14px; display: inline-block;">
                        Acessar Meu Painel Industrial Agora &rarr;
                      </a>
                    </div>
                    <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;">
                    <p style="font-size: 12px; color: #94a3b8; text-align: center;">
                      Dúvidas ou suporte? WhatsApp da equipe: (44) 99807-1870
                    </p>
                  </div>
                `
              })
            });
            console.log('[Cakto Webhook] E-mail de primeiro acesso enviado com sucesso via Resend!');
          } catch (resendErr) {
            console.warn('[Cakto Webhook] Erro ao disparar e-mail Resend:', resendErr.message);
          }
        }
      } catch (dbErr) {
        console.warn('[Cakto Webhook] Erro ao gravar no Supabase:', dbErr.message);
      }
    }

    // Retorna 200 OK sem vazar credenciais na resposta HTTP
    return res.status(200).json({
      received: true,
      order_id: orderId,
      status: isPaid ? 'approved' : 'received'
    });

  } catch (err) {
    console.error('[Cakto Webhook] Erro ao processar:', err);
    return res.status(200).json({ received: true, error: err.message });
  }
};
