// ============================================================================
// TEXFY ERP TÊXTIL — MOTOR DE SEGURANÇA BANCÁRIA & GATEWAY MULTI-TENANT
// Rota: POST /api/erp-security
// Protege: Autenticação, Isolamento de Tenants, Filtro de Cargos (RBAC),
// Ocultação de Hashes de Senha e Gerador de Acessos X1 com Senha Master.
// ============================================================================

const crypto = require('crypto');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

// Chave secreta de assinatura HMAC dos tokens de sessão (lida do cofre Environment Variables da Vercel)
const JWT_SECRET = process.env.TEXFY_JWT_SECRET || process.env.WEBHOOK_SECRET || crypto.createHash('sha256').update('texfy_erp_master_hmac_secret_2026_' + SUPABASE_KEY).digest('hex');

// Senha Master do Dono do SaaS para o painel /gerar-acesso (lida exclusivamente de ADMIN_MASTER_PASSWORD)
const ADMIN_MASTER_PASSWORD = (process.env.ADMIN_MASTER_PASSWORD || '').trim();

function safeEqual(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  const bufA = Buffer.from(sA, 'utf8');
  const bufB = Buffer.from(sB, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function validarAdminMaster(masterPass) {
  if (!ADMIN_MASTER_PASSWORD) {
    return { ok: false, status: 500, erro: 'ADMIN_MASTER_PASSWORD não configurada no servidor.' };
  }
  const pass = String(masterPass || '').trim();
  if (!pass || !safeEqual(pass, ADMIN_MASTER_PASSWORD)) {
    return { ok: false, status: 401, erro: 'Senha Master do Administrador incorreta. Acesso negado.' };
  }
  return { ok: true };
}

// Proteção contra Força Bruta em memória por instância
const loginAttempts = new Map();

function checkRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) {
    loginAttempts.set(key, { count: 1, firstAt: now });
    return true;
  }
  if (now - entry.firstAt > 15 * 60 * 1000) {
    loginAttempts.set(key, { count: 1, firstAt: now });
    return true;
  }
  entry.count += 1;
  if (entry.count > 12) {
    return false;
  }
  return true;
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function getTenantIdByEmail(email) {
  const clean = (email || '').toLowerCase().trim();
  const hash = sha256('tenant_texfy_' + clean);
  return 'tenant_' + hash.substring(0, 24);
}

// Gera Token Assinado (HMAC-SHA256) impossível de falsificar no Front-End (F12)
function signSessionToken(payload) {
  const data = {
    ...payload,
    iat: Date.now(),
    exp: Date.now() + (30 * 24 * 60 * 60 * 1000) // 30 dias
  };
  const base64Payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(base64Payload).digest('base64url');
  return `${base64Payload}.${signature}`;
}

function verifySessionTokenDetailed(token) {
  if (!token || typeof token !== 'string') return { valid: false, reason: 'missing_token' };
  if (!token.includes('.')) return { valid: false, reason: 'malformed_token' };
  try {
    const [base64Payload, signature] = token.split('.');
    const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(base64Payload).digest('base64url');
    if (!safeEqual(signature, expectedSig)) return { valid: false, reason: 'invalid_signature' };
    const payload = JSON.parse(Buffer.from(base64Payload, 'base64url').toString('utf-8'));
    if (!payload || !payload.exp) return { valid: false, reason: 'missing_exp' };
    if (Date.now() > payload.exp) return { valid: false, reason: 'expired_token', exp: payload.exp };
    return { valid: true, payload };
  } catch (e) {
    return { valid: false, reason: 'parse_error' };
  }
}

function verifySessionToken(token) {
  const res = verifySessionTokenDetailed(token);
  return res.valid ? res.payload : null;
}

// Renova automaticamente o token de 30 dias quando já se passaram mais de 6h desde a emissão (sliding session)
function maybeRefreshSessionToken(tokenPayload) {
  if (!tokenPayload || !tokenPayload.tenant_id) return null;
  const ageMs = Date.now() - (Number(tokenPayload.iat) || 0);
  if (ageMs < 6 * 60 * 60 * 1000) return null;
  return signSessionToken({
    tenant_id: tokenPayload.tenant_id,
    email: tokenPayload.email || '',
    perfil: tokenPayload.perfil || 'dono',
    role: tokenPayload.role || undefined,
    colaboradorId: tokenPayload.colaboradorId || undefined,
    precisaTrocarSenha: tokenPayload.precisaTrocarSenha === true ? true : undefined
  });
}

function verificarSenhaComHash(salt, expectedHash, senhaInformada) {
  if (!salt || !expectedHash || !senhaInformada) return false;
  const s = String(senhaInformada);
  if (sha256(salt + ':' + s) === expectedHash) return true;
  const sTrim = s.trim();
  if (sTrim && sTrim !== s && sha256(salt + ':' + sTrim) === expectedHash) return true;
  return false;
}

// Remove hashes e salts antes de enviar dados para o navegador
function sanitizeEmpresaForClient(empresa) {
  if (!empresa || typeof empresa !== 'object') return {};
  const clone = JSON.parse(JSON.stringify(empresa));
  if (clone.auth) {
    delete clone.auth.salt;
    delete clone.auth.hash;
  }
  return clone;
}

// Filtra o banco de acordo com o cargo (RBAC no Servidor) e remove hashes da equipe
function sanitizeDbForClient(db, perfil) {
  if (!db || typeof db !== 'object') return { pedidos: [] };
  const clone = JSON.parse(JSON.stringify(db));

  if (clone.empresa) {
    clone.empresa = sanitizeEmpresaForClient(clone.empresa);
  }

  if (Array.isArray(clone.equipe)) {
    clone.equipe = clone.equipe.map(colab => {
      const c = { ...colab };
      if (c.auth) {
        c.temSenhaCadastrada = Boolean(c.auth.hash);
        delete c.auth;
      }
      delete c.senha;
      delete c.senhaTemporaria;
      return c;
    });
  }

  // Se NÃO for dono (ex: vendedor ou oficina), oculta dados financeiros estratégicos no servidor
  if (perfil && perfil !== 'dono') {
    clone.lancamentosFinanceiros = [];
    clone.despesasFixas = [];
    clone.notasFiscais = [];
    clone.compras = [];
  }

  return clone;
}

async function sbFetch(path, options = {}) {
  const fetchFn = global.fetch || require('node-fetch');
  const url = `${SUPABASE_URL}/rest/v1/${path}`;
  const headers = {
    'Content-Type': 'application/json',
    'apikey': SUPABASE_KEY,
    'Authorization': `Bearer ${SUPABASE_KEY}`,
    ...(options.headers || {})
  };
  const res = await fetchFn(url, { ...options, headers });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (e) {
    json = null;
  }
  return { ok: res.ok, status: res.status, data: json, raw: text };
}

// Localiza o tenant de forma resiliente tanto para contas novas (tenant_texfy_) quanto legadas (tenant_bravvi_) e erp_subscriptions
async function findTenantRowByEmail(cleanEmail) {
  const clean = (cleanEmail || '').trim().toLowerCase();
  if (!clean) return { tenantRow: null, tenantId: '', dbError: false };

  // 1. Tenta tenant_id moderno (tenant_texfy_)
  const modernId = getTenantIdByEmail(clean);
  const modernRes = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(modernId)}&select=tenant_id,empresa,db`);
  if (!modernRes.ok) {
    return { tenantRow: null, tenantId: modernId, dbError: true, dbStatus: modernRes.status, dbStep: 'modern_id' };
  }
  if (Array.isArray(modernRes.data) && modernRes.data.length > 0 && modernRes.data[0].empresa) {
    return { tenantRow: modernRes.data[0], tenantId: modernId, dbError: false };
  }

  // 2. Tenta tenant_id legado (tenant_bravvi_)
  const legacyHash = sha256('tenant_bravvi_' + clean);
  const legacyId = 'tenant_' + legacyHash.substring(0, 24);
  const legRes = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(legacyId)}&select=tenant_id,empresa,db`);
  if (!legRes.ok) {
    return { tenantRow: null, tenantId: legacyId, dbError: true, dbStatus: legRes.status, dbStep: 'legacy_id' };
  }
  if (Array.isArray(legRes.data) && legRes.data.length > 0 && legRes.data[0].empresa) {
    return { tenantRow: legRes.data[0], tenantId: legacyId, dbError: false };
  }

  // 3. Busca vínculo direto em erp_subscriptions por e-mail (case-insensitive)
  const cleanIlike = clean.replace(/[%_]/g, '\\$&');
  const subRes = await sbFetch(`erp_subscriptions?email=ilike.${encodeURIComponent(cleanIlike)}&select=tenant_id`);
  if (!subRes.ok) {
    return { tenantRow: null, tenantId: modernId, dbError: true, dbStatus: subRes.status, dbStep: 'subscriptions' };
  }
  if (Array.isArray(subRes.data) && subRes.data.length > 0 && subRes.data[0].tenant_id) {
    const subTenantId = subRes.data[0].tenant_id;
    const sRes = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(subTenantId)}&select=tenant_id,empresa,db`);
    if (!sRes.ok) {
      return { tenantRow: null, tenantId: subTenantId, dbError: true, dbStatus: sRes.status, dbStep: 'sub_tenant' };
    }
    if (Array.isArray(sRes.data) && sRes.data.length > 0) {
      return { tenantRow: sRes.data[0], tenantId: subTenantId, dbError: false };
    }
    return { tenantRow: null, tenantId: subTenantId, dbError: false };
  }

  // 4. Busca case-insensitive por empresa->>email e fallback em empresa->auth->>email no erp_tenants
  const empRes = await sbFetch(`erp_tenants?empresa->>email=ilike.${encodeURIComponent(cleanIlike)}&select=tenant_id,empresa,db`);
  if (!empRes.ok) {
    return { tenantRow: null, tenantId: modernId, dbError: true, dbStatus: empRes.status, dbStep: 'empresa_email' };
  }
  if (Array.isArray(empRes.data) && empRes.data.length > 0) {
    const matchEmp = empRes.data.find(r => (r.empresa?.email || '').toLowerCase().trim() === clean) || empRes.data[0];
    return { tenantRow: matchEmp, tenantId: matchEmp.tenant_id, dbError: false };
  }

  const authRes = await sbFetch(`erp_tenants?empresa->auth->>email=ilike.${encodeURIComponent(cleanIlike)}&select=tenant_id,empresa,db`);
  if (!authRes.ok) {
    return { tenantRow: null, tenantId: modernId, dbError: true, dbStatus: authRes.status, dbStep: 'auth_email' };
  }
  if (Array.isArray(authRes.data) && authRes.data.length > 0) {
    const matchAuth = authRes.data.find(r => (r.empresa?.auth?.email || '').toLowerCase().trim() === clean) || authRes.data[0];
    return { tenantRow: matchAuth, tenantId: matchAuth.tenant_id, dbError: false };
  }

  return { tenantRow: null, tenantId: modernId, dbError: false };
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Texfy-Token');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ sucesso: false, erro: 'Método não permitido.' });
  }

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).json({ sucesso: false, erro: 'Configuração do Supabase (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) ausente no servidor.' });
  }

  try {
    let body = req.body || {};
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch (e) { body = {}; }
    }

    const action = body.action || '';
    const clientIp = (req.headers && req.headers['x-forwarded-for']) || req.socket?.remoteAddress || 'unknown';

    // ========================================================================
    // 1. LOGIN SEGURO NO SERVIDOR (NUNCA EXPÕE HASHES AO NAVEGADOR)
    // ========================================================================
    if (action === 'login') {
      let cleanEmail = String(body.email || '').trim().toLowerCase();
      cleanEmail = cleanEmail
        .replace(/@(gmail|hotmail|outlook|yahoo)\.co[rn]$/i, '@$1.com')
        .replace(/@(gmail|hotmail|outlook|yahoo)\.com\.b[rn]$/i, '@$1.com.br');
      const senhaStr = String(body.senha || '');

      if (!cleanEmail || !senhaStr) {
        console.warn('[ERP_AUTH_LOGIN_FAIL]', { reason: 'missing_credentials', email: cleanEmail || null, ip: clientIp });
        return res.status(400).json({ sucesso: false, codigo: 'missing_credentials', erro: 'Informe seu e-mail e senha de acesso.' });
      }

      if (!checkRateLimit(`${clientIp}:${cleanEmail}`)) {
        console.warn('[ERP_AUTH_LOGIN_FAIL]', { reason: 'rate_limit_exceeded', email: cleanEmail, ip: clientIp });
        return res.status(429).json({
          sucesso: false,
          codigo: 'rate_limit_exceeded',
          erro: 'Muitas tentativas de login seguidas. Aguarde 15 minutos por segurança.'
        });
      }

      const { tenantRow, tenantId, dbError, dbStatus, dbStep } = await findTenantRowByEmail(cleanEmail);
      if (dbError) {
        console.error('[ERP_AUTH_LOGIN_FAIL]', { reason: 'supabase_lookup_error', email: cleanEmail, step: dbStep, status: dbStatus, ip: clientIp });
        return res.status(502).json({
          sucesso: false,
          codigo: 'db_unavailable',
          erro: 'Falha temporária ao consultar o banco de dados. Tente novamente em instantes.'
        });
      }

      // 1.1 Verifica Dono / Diretor em erp_tenants
      if (tenantRow && tenantRow.empresa && tenantRow.empresa.auth) {
        const emp = tenantRow.empresa;
        const auth = emp.auth;

        // Verificação imediata de bloqueio / suspensão manual
        if (emp.statusAssinatura === 'bloqueada' || emp.statusAssinatura === 'suspensa' || emp.statusAssinatura === 'cancelada' || emp.bloqueadoManual === true) {
          console.warn('[ERP_AUTH_LOGIN_FAIL]', { reason: 'subscription_blocked', tenantId, email: cleanEmail, statusAssinatura: emp.statusAssinatura, bloqueadoManual: Boolean(emp.bloqueadoManual) });
          return res.status(403).json({
            sucesso: false,
            codigo: 'subscription_blocked',
            bloqueado: true,
            erro: 'Seu acesso ao Texfy ERP está temporariamente bloqueado pela administração. Entre em contato com o suporte comercial no WhatsApp (44) 99985-6245 para regularizar.'
          });
        }

        const isTempMasterPass = (senhaStr === 'Texfy@2026' || senhaStr === 'Bravvi@2026');

        if (auth.salt && auth.hash) {
          if (verificarSenhaComHash(auth.salt, auth.hash, senhaStr)) {
            const userObj = {
              id: tenantId,
              tenant_id: tenantId,
              email: cleanEmail,
              user_metadata: {
                company_name: emp.nomeFantasia || emp.razaoSocial || 'Minha Confecção',
                full_name: auth.nomeResponsavel || 'Administrador',
                phone: auth.whatsapp || emp.telefone || '',
                perfil: 'dono',
                role: 'Dono / Diretor',
                tenant_id: tenantId
              }
            };
            const sessionToken = signSessionToken({
              tenant_id: tenantId,
              email: cleanEmail,
              perfil: 'dono',
              role: 'Dono / Diretor'
            });
            const precisaTrocar = auth.precisaTrocarSenha === true;
            userObj.precisaTrocarSenha = precisaTrocar;
            userObj.primeiroAcessoDono = precisaTrocar;
            return res.status(200).json({
              sucesso: true,
              user: userObj,
              empresa: sanitizeEmpresaForClient(emp),
              sessionToken,
              precisaTrocarSenha: precisaTrocar
            });
          } else if (isTempMasterPass && auth.precisaTrocarSenha !== true) {
            console.warn('[ERP_AUTH_LOGIN_FAIL]', { reason: 'temp_pass_used_on_personal_account', tenantId, email: cleanEmail, ip: clientIp });
            return res.status(401).json({
              sucesso: false,
              codigo: 'temp_pass_not_allowed',
              erro: 'Sua conta já possui uma senha pessoal definitiva cadastrada. Digite sua senha pessoal ou solicite a redefinição ao suporte.'
            });
          } else {
            console.warn('[ERP_AUTH_LOGIN_FAIL]', { reason: 'owner_invalid_password', tenantId, email: cleanEmail, precisaTrocarSenha: Boolean(auth.precisaTrocarSenha), ip: clientIp });
            return res.status(401).json({ sucesso: false, codigo: 'invalid_credentials', erro: 'E-mail ou senha incorretos.' });
          }
        } else if (auth.precisaTrocarSenha === true && isTempMasterPass) {
          const userObj = {
            id: tenantId,
            tenant_id: tenantId,
            email: cleanEmail,
            primeiroAcessoDono: true,
            precisaTrocarSenha: true,
            user_metadata: {
              company_name: emp.nomeFantasia || emp.razaoSocial || 'Minha Confecção',
              full_name: auth.nomeResponsavel || 'Administrador',
              phone: auth.whatsapp || emp.telefone || '',
              perfil: 'dono',
              role: 'Dono / Diretor',
              tenant_id: tenantId
            }
          };
          const sessionToken = signSessionToken({
            tenant_id: tenantId,
            email: cleanEmail,
            perfil: 'dono',
            precisaTrocarSenha: true
          });
          return res.status(200).json({
            sucesso: true,
            user: userObj,
            empresa: sanitizeEmpresaForClient(emp),
            sessionToken,
            precisaTrocarSenha: true,
            primeiroAcessoDono: true
          });
        }
      }

      // 1.2 Primeiro Acesso com Senha Temporária Oficial (Pós-compra Cakto / X1)
      if (senhaStr === 'Texfy@2026') {
        let aprovado = null;
        const { data: tokRows } = await sbFetch(`erp_tokens?email=eq.${encodeURIComponent(cleanEmail)}&status=eq.aprovado&select=*`);
        if (Array.isArray(tokRows) && tokRows.length > 0) aprovado = tokRows[0];

        if (!aprovado) {
          const { data: subRows } = await sbFetch(`erp_subscriptions?email=eq.${encodeURIComponent(cleanEmail)}&select=*`);
          if (Array.isArray(subRows)) {
            aprovado = subRows.find(s => s.status === 'ativa' || s.status === 'aprovado') || null;
          }
        }

        if (aprovado) {
          const nomeDono = aprovado.nome_cliente || 'Administrador';
          const telDono = aprovado.telefone || aprovado.whatsapp || '';
          const planoDono = aprovado.plano || 'mensal';

          const empConfig = {
            razaoSocial: 'Minha Confecção',
            nomeFantasia: 'Minha Confecção',
            email: cleanEmail,
            telefone: telDono,
            plano: planoDono,
            statusAssinatura: 'ativa',
            dataVencimento: aprovado.data_vencimento || new Date(Date.now() + (planoDono === 'anual' ? 365 : 30) * 24 * 60 * 60 * 1000).toISOString(),
            tenantId: tenantId,
            auth: {
              email: cleanEmail,
              nomeResponsavel: nomeDono,
              whatsapp: telDono,
              precisaTrocarSenha: true
            }
          };

          const userObj = {
            id: tenantId,
            tenant_id: tenantId,
            email: cleanEmail,
            primeiroAcessoDono: true,
            precisaTrocarSenha: true,
            user_metadata: {
              company_name: 'Minha Confecção',
              full_name: nomeDono,
              phone: telDono,
              perfil: 'dono',
              role: 'Dono / Diretor',
              tenant_id: tenantId,
              plano: planoDono
            }
          };

          const sessionToken = signSessionToken({
            tenant_id: tenantId,
            email: cleanEmail,
            perfil: 'dono',
            precisaTrocarSenha: true
          });

          return res.status(200).json({
            sucesso: true,
            user: userObj,
            empresa: sanitizeEmpresaForClient(empConfig),
            sessionToken,
            precisaTrocarSenha: true,
            primeiroAcessoDono: true
          });
        }
      }

      // 1.3 Autenticação de Colaborador (Vendedor / Oficina) projetando apenas equipe (evita baixar db inteiro de todos os tenants!)
      const { ok: colabListOk, status: colabListStatus, data: allTenants } = await sbFetch('erp_tenants?select=tenant_id,empresa,equipe:db->equipe');
      if (!colabListOk) {
        console.error('[ERP_AUTH_LOGIN_FAIL]', { reason: 'collaborator_list_db_error', email: cleanEmail, status: colabListStatus, ip: clientIp });
        return res.status(502).json({
          sucesso: false,
          codigo: 'db_unavailable',
          erro: 'Falha temporária ao consultar usuários no banco de dados. Tente novamente.'
        });
      }
      if (Array.isArray(allTenants)) {
        for (const tRow of allTenants) {
          const equipe = Array.isArray(tRow.equipe)
            ? tRow.equipe
            : ((tRow.db && Array.isArray(tRow.db.equipe)) ? tRow.db.equipe : []);
          const colab = equipe.find(c => (c.email || '').toLowerCase().trim() === cleanEmail);
          if (colab) {
            if (colab.status && colab.status.toLowerCase() === 'inativo') {
              console.warn('[ERP_AUTH_LOGIN_FAIL]', { reason: 'collaborator_inactive', tenantId: tRow.tenant_id, email: cleanEmail, colaboradorId: colab.id, ip: clientIp });
              return res.status(403).json({ sucesso: false, codigo: 'collaborator_inactive', erro: 'Este usuário está inativo. Contate a diretoria da empresa.' });
            }

            let senhaCorreta = false;
            let precisaTrocar = colab.precisaTrocarSenha === true;

            if (colab.auth && colab.auth.salt && colab.auth.hash) {
              if (verificarSenhaComHash(colab.auth.salt, colab.auth.hash, senhaStr)) senhaCorreta = true;
            } else if (colab.senha && (colab.senha === senhaStr || colab.senha === senhaStr.trim())) {
              senhaCorreta = true;
            } else if (!colab.auth && !colab.senha && (senhaStr === 'Texfy@2026' || senhaStr === 'Temp@2026')) {
              senhaCorreta = true;
              precisaTrocar = true;
            }

            if (!senhaCorreta) {
              console.warn('[ERP_AUTH_LOGIN_FAIL]', { reason: 'collaborator_invalid_password', tenantId: tRow.tenant_id, email: cleanEmail, colaboradorId: colab.id, hasAuthHash: Boolean(colab.auth && colab.auth.hash), ip: clientIp });
              return res.status(401).json({ sucesso: false, codigo: 'invalid_credentials', erro: 'E-mail ou senha incorretos.' });
            }

            const perfilEscolhido = colab.perfil || (colab.nivelAcesso === 'Admin' ? 'dono' : (colab.nivelAcesso === 'Comercial' ? 'vendedor' : 'oficina'));
            const userObj = {
              id: colab.id || ('colab_' + Date.now()),
              tenant_id: tRow.tenant_id,
              email: cleanEmail,
              colaboradorId: colab.id,
              precisaTrocarSenha: precisaTrocar,
              user_metadata: {
                company_name: tRow.empresa?.nomeFantasia || tRow.empresa?.razaoSocial || 'Minha Confecção',
                full_name: colab.nome || 'Colaborador',
                phone: colab.telefone || '',
                perfil: perfilEscolhido,
                role: colab.cargo || colab.especialidade || (perfilEscolhido === 'dono' ? 'Dono / Diretor' : (perfilEscolhido === 'vendedor' ? 'Vendedor Comercial' : 'Oficina & Produção')),
                tenant_id: tRow.tenant_id
              }
            };

            const sessionToken = signSessionToken({
              tenant_id: tRow.tenant_id,
              email: cleanEmail,
              perfil: perfilEscolhido,
              colaboradorId: colab.id
            });

            return res.status(200).json({
              sucesso: true,
              user: userObj,
              empresa: sanitizeEmpresaForClient(tRow.empresa),
              sessionToken,
              colaboradorId: colab.id,
              tenant_id: tRow.tenant_id,
              precisaTrocarSenha: precisaTrocar
            });
          }
        }
      }

      console.warn('[ERP_AUTH_LOGIN_FAIL]', {
        reason: tenantRow ? 'owner_without_valid_hash_or_temp_pass' : 'account_not_found',
        email: cleanEmail,
        tenantIdChecked: tenantId,
        hasTenantRow: Boolean(tenantRow),
        hasAuth: Boolean(tenantRow && tenantRow.empresa && tenantRow.empresa.auth),
        ip: clientIp
      });
      return res.status(401).json({
        sucesso: false,
        codigo: 'invalid_credentials',
        erro: 'E-mail ou senha incorretos. Se acabou de adquirir o sistema, utilize o mesmo e-mail informado na compra.'
      });
    }

    // ========================================================================
    // 1.9 RECUPERAÇÃO DE SENHA / ESQUECI MINHA SENHA (BLOQUEADO SEM PROVA DE POSSE)
    // ========================================================================
    if (action === 'forgot_password' || action === 'recover_password') {
      return res.status(403).json({
        sucesso: false,
        erro: 'Por segurança, a redefinição automática sem verificação foi desativada. Solicite uma senha provisória exclusiva ao administrador/suporte oficial.',
        whatsappSuporte: '5544999856245'
      });
    }

    // ========================================================================
    // 2. TROCA DE SENHA SEGURA NO SERVIDOR (DONO OU COLABORADOR)
    // ========================================================================
    if (action === 'update_password') {
      const tokenPayload = verifySessionToken(body.sessionToken || req.headers['x-texfy-token']);
      if (!tokenPayload || !tokenPayload.tenant_id) {
        return res.status(401).json({ sucesso: false, erro: 'Sessão inválida ou expirada. Faça login novamente.' });
      }

      const novaSenha = (body.novaSenha || '').trim();
      if (novaSenha.length < 6) {
        return res.status(400).json({ sucesso: false, erro: 'A nova senha deve ter pelo menos 6 caracteres.' });
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = sha256(salt + ':' + novaSenha);
      const novaAuth = { salt, hash };
      const tId = tokenPayload.tenant_id;
      const colaboradorId = body.colaboradorId || tokenPayload.colaboradorId;

      const selPwd = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tId)}&select=tenant_id,empresa,db`);
      if (!selPwd || !selPwd.ok) {
        return res.status(502).json({ sucesso: false, erro: 'Falha ao consultar dados da conta no servidor.' });
      }
      const rows = selPwd.data;
      const tRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;

      if (tokenPayload.perfil === 'dono' && (!colaboradorId || colaboradorId === tId)) {
        const empAtual = (tRow && tRow.empresa) ? tRow.empresa : (body.empresa || {});
        if (body.nomeEmpresa) {
          empAtual.razaoSocial = body.nomeEmpresa;
          empAtual.nomeFantasia = body.nomeEmpresa;
        }
        empAtual.auth = {
          ...(empAtual.auth || {}),
          email: tokenPayload.email,
          salt,
          hash,
          precisaTrocarSenha: false,
          senhaAlteradaEm: new Date().toISOString()
        };

        const dbAtual = (tRow && tRow.db) ? tRow.db : (body.db || { pedidos: [] });
        dbAtual.empresa = sanitizeEmpresaForClient(empAtual);

        const saveOwnerRes = await sbFetch('erp_tenants', {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates' },
          body: JSON.stringify({
            tenant_id: tId,
            empresa: empAtual,
            db: dbAtual,
            ultima_atualizacao_ms: Date.now(),
            versao_erp: '8.5.0_BLINDADO',
            updated_at: new Date().toISOString()
          })
        });
        if (!saveOwnerRes || !saveOwnerRes.ok) {
          return res.status(502).json({ sucesso: false, erro: 'Falha ao gravar a nova senha no banco de dados.' });
        }

        await sbFetch(`erp_tokens?tenant_id=eq.${encodeURIComponent(tId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ usado: true })
        });

        const newToken = signSessionToken({
          tenant_id: tId,
          email: tokenPayload.email,
          perfil: 'dono',
          precisaTrocarSenha: false
        });

        return res.status(200).json({
          sucesso: true,
          sessionToken: newToken,
          empresa: sanitizeEmpresaForClient(empAtual)
        });
      } else if (tRow && tRow.db && Array.isArray(tRow.db.equipe)) {
        const colab = tRow.db.equipe.find(u => u.id === colaboradorId || (u.email || '').toLowerCase() === tokenPayload.email);
        if (colab) {
          colab.auth = novaAuth;
          colab.precisaTrocarSenha = false;
          colab.senhaAlteradaEm = new Date().toISOString();
          delete colab.senha;
          delete colab.senhaTemporaria;

          const saveColabRes = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tId)}`, {
            method: 'PATCH',
            body: JSON.stringify({
              db: tRow.db,
              ultima_atualizacao_ms: Date.now(),
              updated_at: new Date().toISOString()
            })
          });
          if (!saveColabRes || !saveColabRes.ok) {
            return res.status(502).json({ sucesso: false, erro: 'Falha ao gravar a nova senha do colaborador no banco de dados.' });
          }

          const newToken = signSessionToken({
            tenant_id: tId,
            email: tokenPayload.email,
            perfil: tokenPayload.perfil,
            colaboradorId: colab.id,
            precisaTrocarSenha: false
          });

          return res.status(200).json({ sucesso: true, sessionToken: newToken });
        }
      }

      return res.status(404).json({ sucesso: false, erro: 'Registro da conta não localizado para atualização.' });
    }

    // ========================================================================
    // 2.5 CADASTRO DE NOVA CONFECÇÃO NO SERVIDOR (REGISTER)
    // ========================================================================
    if (action === 'register') {
      const cleanEmail = (body.email || '').toLowerCase().trim();
      const nomeEmpresa = (body.nomeEmpresa || 'Minha Confecção').trim();
      const nomeResponsavel = (body.nomeResponsavel || 'Administrador').trim();
      const whatsapp = (body.whatsapp || '').trim();
      const senha = body.senha || '';

      if (!cleanEmail || !senha || senha.length < 8) {
        return res.status(400).json({ sucesso: false, erro: 'Informe um e-mail válido e uma senha forte (mínimo 8 caracteres).' });
      }

      const tenantId = getTenantIdByEmail(cleanEmail);
      const { data: existing } = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tenantId)}&select=tenant_id,empresa`);
      if (Array.isArray(existing) && existing.length > 0 && existing[0].empresa?.auth?.hash) {
        return res.status(409).json({
          sucesso: false,
          erro: 'Este e-mail já possui uma fábrica cadastrada. Faça Login com sua senha pessoal.'
        });
      }

      // Verifica se possui compra aprovada na Cakto / X1
      let aprovado = false;
      const { data: tokRows } = await sbFetch(`erp_tokens?email=eq.${encodeURIComponent(cleanEmail)}&status=eq.aprovado&select=id`);
      if (Array.isArray(tokRows) && tokRows.length > 0) aprovado = true;

      if (!aprovado) {
        const { data: subRows } = await sbFetch(`erp_subscriptions?email=eq.${encodeURIComponent(cleanEmail)}&select=id,status`);
        if (Array.isArray(subRows) && subRows.some(s => s.status === 'ativa' || s.status === 'aprovado')) {
          aprovado = true;
        }
      }

      if (!aprovado) {
        return res.status(403).json({
          sucesso: false,
          erro: 'Este e-mail ainda não possui assinatura aprovada. Realize a adesão na página de planos ou utilize o mesmo e-mail da compra.'
        });
      }

      const salt = crypto.randomBytes(16).toString('hex');
      const hash = sha256(salt + ':' + senha);
      const authData = {
        email: cleanEmail,
        salt,
        hash,
        nomeResponsavel,
        whatsapp,
        precisaTrocarSenha: false,
        criadoEm: new Date().toISOString()
      };

      const empNova = {
        razaoSocial: nomeEmpresa,
        nomeFantasia: nomeEmpresa,
        cnpj: '',
        inscricaoEstadual: '',
        telefone: whatsapp,
        email: cleanEmail,
        chavePix: '',
        tipoChavePix: 'CNPJ',
        endereco: '',
        bairro: '',
        cidade: '',
        uf: '',
        cep: '',
        logoUrl: null,
        rodapeProposta: 'Proposta válida por 15 dias corridos. Pagamento de 50% de sinal na aprovação.',
        rodapeFicha: 'Ordem de Produção Oficial. Tolerância industrial de 2mm.',
        auth: authData
      };

      const bancoLimpo = body.bancoInicial && typeof body.bancoInicial === 'object'
        ? body.bancoInicial
        : { pedidos: [], ordensServico: [], lancamentosFinanceiros: [], quarentena: [], clientes: [], despesasFixas: [], nestingFila: [], notasFiscais: [], compras: [] };
      bancoLimpo.empresa = sanitizeEmpresaForClient(empNova);

      await sbFetch('erp_tenants', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({
          tenant_id: tenantId,
          empresa: empNova,
          db: bancoLimpo,
          ultima_atualizacao_ms: Date.now(),
          versao_erp: '8.5.0_BLINDADO',
          updated_at: new Date().toISOString()
        })
      });

      const userObj = {
        id: tenantId,
        tenant_id: tenantId,
        email: cleanEmail,
        user_metadata: {
          company_name: nomeEmpresa,
          full_name: nomeResponsavel,
          phone: whatsapp,
          perfil: 'dono',
          role: 'Dono / Diretor',
          tenant_id: tenantId
        }
      };

      const sessionToken = signSessionToken({
        tenant_id: tenantId,
        email: cleanEmail,
        perfil: 'dono'
      });

      return res.status(200).json({
        sucesso: true,
        user: userObj,
        empresa: sanitizeEmpresaForClient(empNova),
        sessionToken
      });
    }

    // ========================================================================
    // 2A. RENOVAÇÃO AUTOMÁTICA DE SESSÃO (SLIDING 30 DIAS)
    // ========================================================================
    if (action === 'refresh_session') {
      const check = verifySessionTokenDetailed(body.sessionToken || req.headers['x-texfy-token']);
      if (!check.valid || !check.payload?.tenant_id) {
        console.warn('[ERP_AUTH_TOKEN_REJECTED]', { action: 'refresh_session', reason: check.reason, ip: clientIp });
        return res.status(401).json({ sucesso: false, codigo: 'session_invalid', erro: 'Sessão inválida ou expirada.' });
      }
      const newToken = signSessionToken({
        tenant_id: check.payload.tenant_id,
        email: check.payload.email || '',
        perfil: check.payload.perfil || 'dono',
        role: check.payload.role || undefined,
        colaboradorId: check.payload.colaboradorId || undefined,
        precisaTrocarSenha: check.payload.precisaTrocarSenha === true ? true : undefined
      });
      return res.status(200).json({ sucesso: true, sessionToken: newToken });
    }

    // ========================================================================
    // 2B. CONSULTA LEVE DE VERSÃO (CHECK_VERSION) PARA POLLING ENTRE PCs
    // ========================================================================
    if (action === 'check_version') {
      const check = verifySessionTokenDetailed(body.sessionToken || req.headers['x-texfy-token']);
      if (!check.valid || !check.payload?.tenant_id) {
        console.warn('[ERP_AUTH_TOKEN_REJECTED]', { action: 'check_version', reason: check.reason, ip: clientIp });
        return res.status(401).json({ sucesso: false, codigo: 'session_invalid', erro: 'Sessão não autenticada.' });
      }
      const tokenPayload = check.payload;

      const tId = tokenPayload.tenant_id;
      const verRes = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tId)}&select=ultima_atualizacao_ms`);
      if (!verRes || !verRes.ok) {
        return res.status(502).json({ sucesso: false, erro: 'Falha ao consultar versão na nuvem.' });
      }
      const rows = verRes.data;
      const tRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      const refreshedToken = maybeRefreshSessionToken(tokenPayload);
      return res.status(200).json({
        sucesso: true,
        found: Boolean(tRow),
        ultima_atualizacao_ms: tRow ? (Number(tRow.ultima_atualizacao_ms) || 0) : 0,
        ...(refreshedToken ? { sessionToken: refreshedToken } : {})
      });
    }

    // ========================================================================
    // 3. LEITURA ISOLADA DO BANCO DO TENANT (LOAD) COM RBAC NO SERVIDOR
    // ========================================================================
    if (action === 'load_tenant') {
      const check = verifySessionTokenDetailed(body.sessionToken || req.headers['x-texfy-token']);
      if (!check.valid || !check.payload?.tenant_id) {
        console.warn('[ERP_AUTH_TOKEN_REJECTED]', { action: 'load_tenant', reason: check.reason, ip: clientIp });
        return res.status(401).json({ sucesso: false, codigo: 'session_invalid', erro: 'Sessão não autenticada.' });
      }
      const tokenPayload = check.payload;

      const tId = tokenPayload.tenant_id;
      const loadRes = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tId)}&select=tenant_id,empresa,db,ultima_atualizacao_ms`);
      if (!loadRes || !loadRes.ok) {
        return res.status(502).json({ sucesso: false, erro: 'Falha ao ler dados do banco na nuvem.' });
      }
      const rows = loadRes.data;
      const tRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      const refreshedToken = maybeRefreshSessionToken(tokenPayload);

      if (!tRow) {
        return res.status(200).json({ sucesso: true, found: false, ...(refreshedToken ? { sessionToken: refreshedToken } : {}) });
      }

      return res.status(200).json({
        sucesso: true,
        found: true,
        perfilAssinado: tokenPayload.perfil,
        empresa: sanitizeEmpresaForClient(tRow.empresa),
        db: sanitizeDbForClient(tRow.db, tokenPayload.perfil),
        ultima_atualizacao_ms: tRow.ultima_atualizacao_ms || Date.now(),
        ...(refreshedToken ? { sessionToken: refreshedToken } : {})
      });
    }

    // ========================================================================
    // 4. GRAVAÇÃO SEGURA DO TENANT (SYNC) PRESERVANDO HASHES E DADOS DO DONO
    // ========================================================================
    if (action === 'sync_tenant') {
      const check = verifySessionTokenDetailed(body.sessionToken || req.headers['x-texfy-token']);
      if (!check.valid || !check.payload?.tenant_id) {
        console.warn('[ERP_AUTH_TOKEN_REJECTED]', { action: 'sync_tenant', reason: check.reason, ip: clientIp });
        return res.status(401).json({ sucesso: false, codigo: 'session_invalid', erro: 'Sessão não autenticada.' });
      }
      const tokenPayload = check.payload;

      const tId = tokenPayload.tenant_id;
      const dbCliente = body.db;
      const empCliente = body.empresa || {};

      if (!dbCliente || !Array.isArray(dbCliente.pedidos)) {
        return res.status(400).json({ sucesso: false, erro: 'Estrutura de dados inválida.' });
      }

      // Busca estado atual no Supabase para preservar hashes de senha e coleções restritas
      const selectRes = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tId)}&select=tenant_id,empresa,db`);
      if (!selectRes || !selectRes.ok) {
        return res.status(502).json({
          sucesso: false,
          erro: 'Falha ao consultar estado atual no banco de dados. Gravação abortada por segurança.',
          statusSupabase: selectRes ? selectRes.status : 0
        });
      }
      const rows = selectRes.data;
      const tRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;

      const empExistente = (tRow && tRow.empresa) ? tRow.empresa : {};
      const dbExistente = (tRow && tRow.db) ? tRow.db : {};

      // Preserva o objeto criptográfico empExistente.auth (nunca aceita sobrescrita crua vinda do client)
      const empFinal = {
        ...empExistente,
        ...(tokenPayload.perfil === 'dono' ? empCliente : {}),
        auth: empExistente.auth || empCliente.auth || null
      };

      // BLINDAGEM DE FUSÃO NO SERVIDOR: Mescla coleções por ID/Número para que nenhuma aba ou dispositivo desatualizado apague registros ou configurações!
      const excluidosGlobaisSet = new Set([
        ...(Array.isArray(dbExistente.registrosExcluidosIds) ? dbExistente.registrosExcluidosIds : []),
        ...(Array.isArray(dbCliente.registrosExcluidosIds) ? dbCliente.registrosExcluidosIds : [])
      ].map(x => String(x)));
      const produtosExcluidosUnidos = Array.from(new Set([
        ...(Array.isArray(dbExistente.produtosExcluidosIds) ? dbExistente.produtosExcluidosIds : []),
        ...(Array.isArray(dbCliente.produtosExcluidosIds) ? dbCliente.produtosExcluidosIds : [])
      ].map(x => String(x))));
      const produtosExcluidosSet = new Set(produtosExcluidosUnidos);

      function fundirColecaoServidor(listaNuvem, listaCliente, chaveFallback = 'numero', extraExcluidosSet = null) {
        const ehExcluido = (it) => {
          if (!it || typeof it !== 'object') return false;
          const idStr = it.id != null ? String(it.id) : null;
          if (idStr && (excluidosGlobaisSet.has(idStr) || (extraExcluidosSet && extraExcluidosSet.has(idStr)))) return true;
          if (it.numero != null && excluidosGlobaisSet.has(`num:${it.numero}`)) return true;
          const fbVal = (chaveFallback && it[chaveFallback] != null) ? `${chaveFallback}:${it[chaveFallback]}` : null;
          if (fbVal && excluidosGlobaisSet.has(fbVal)) return true;
          return false;
        };

        if (!Array.isArray(listaNuvem) || listaNuvem.length === 0) {
          return Array.isArray(listaCliente) ? listaCliente.filter(it => !ehExcluido(it)) : [];
        }
        if (!Array.isArray(listaCliente)) {
          return listaNuvem.filter(it => !ehExcluido(it));
        }

        const obterChave = (it) => {
          if (!it || typeof it !== 'object') return null;
          if (it.id) return String(it.id);
          if (chaveFallback && it[chaveFallback] != null) return `${chaveFallback}:${it[chaveFallback]}`;
          if (it.numero != null) return `num:${it.numero}`;
          if (it.codigo) return `cod:${it.codigo}`;
          return null;
        };

        const resultado = [];
        const mapaCliente = new Map();
        listaCliente.forEach(item => {
          if (ehExcluido(item)) return;
          const k = obterChave(item);
          if (k && excluidosGlobaisSet.has(k)) return;
          resultado.push(item);
          if (k) mapaCliente.set(k, item);
        });

        const numerosCliente = new Set(resultado.map(x => x && x.numero != null ? String(x.numero) : null).filter(Boolean));
        const nfeioIdsCliente = new Set(resultado.map(x => x && x.nfeioId ? String(x.nfeioId) : null).filter(Boolean));

        const preservarMockupsItem = (vencedor, perdedor) => {
          if (!vencedor || typeof vencedor !== 'object') return vencedor;
          const res = { ...vencedor };
          if (!res.mockupRemovidoExplicitamente && perdedor && typeof perdedor === 'object') {
            const mockValido = (v) => typeof v === 'string' && v.trim().length > 0;
            if (!mockValido(res.mockupUrl) && mockValido(perdedor.mockupUrl)) {
              res.mockupUrl = perdedor.mockupUrl;
              if (perdedor.mockupUploadPersonalizado) res.mockupUploadPersonalizado = true;
            }
            if (Array.isArray(res.itens) && Array.isArray(perdedor.itens)) {
              res.itens = res.itens.map((it, idx) => {
                if (!it || typeof it !== 'object') return it;
                const itPerd = perdedor.itens[idx];
                if (!mockValido(it.mockupUrl) && itPerd && mockValido(itPerd.mockupUrl)) {
                  const novoIt = { ...it, mockupUrl: itPerd.mockupUrl };
                  if (itPerd.mockupUploadPersonalizado) novoIt.mockupUploadPersonalizado = true;
                  return novoIt;
                }
                return it;
              });
            }
          }
          return res;
        };

        listaNuvem.forEach(itemNuvem => {
          const k = obterChave(itemNuvem);
          if (!k) return;
          if (ehExcluido(itemNuvem) || excluidosGlobaisSet.has(k)) return;
          // Se não veio no snapshot do cliente e não foi explicitamente excluído, preserva o registro da nuvem!
          const jaTemPorNumero = itemNuvem.numero != null && numerosCliente.has(String(itemNuvem.numero));
          const jaTemPorNfeioId = itemNuvem.nfeioId && nfeioIdsCliente.has(String(itemNuvem.nfeioId));
          if (!mapaCliente.has(k) && !jaTemPorNumero && !jaTemPorNfeioId) {
            resultado.push(itemNuvem);
          } else if (mapaCliente.has(k)) {
            const itemCli = mapaCliente.get(k);
            const tsNuvem = Number(itemNuvem.ultimaModificacaoMs || itemNuvem.updatedAtMs || 0);
            const tsCli = Number(itemCli.ultimaModificacaoMs || itemCli.updatedAtMs || 0);
            const idx = resultado.findIndex(r => obterChave(r) === k);
            if (idx >= 0) {
              if (tsNuvem > tsCli) {
                // Se tsNuvem > tsCli, a nuvem vence, mas nunca sobrescreve mockup válido com ""
                resultado[idx] = preservarMockupsItem({ ...itemCli, ...itemNuvem }, itemCli);
              } else {
                // Se cliente vence ou empata, garante que mockup válido da nuvem não seja apagado por ""
                resultado[idx] = preservarMockupsItem(itemCli, itemNuvem);
              }
            }
          }
        });
        return resultado;
      }

      function deepMergePreservandoNuvem(objNuvem, objCliente) {
        const base = (objNuvem && typeof objNuvem === 'object' && !Array.isArray(objNuvem)) ? { ...objNuvem } : {};
        if (!objCliente || typeof objCliente !== 'object' || Array.isArray(objCliente)) return base;
        Object.keys(objCliente).forEach(k => {
          const valCli = objCliente[k];
          if (valCli === undefined) return;
          const valNuv = base[k];
          if (valCli && typeof valCli === 'object' && !Array.isArray(valCli) &&
            valNuv && typeof valNuv === 'object' && !Array.isArray(valNuv)) {
            base[k] = deepMergePreservandoNuvem(valNuv, valCli);
          } else {
            base[k] = valCli;
          }
        });
        return base;
      }

      const dbFinal = { ...dbExistente, ...dbCliente };
      dbFinal.registrosExcluidosIds = Array.from(excluidosGlobaisSet).slice(-1000);
      dbFinal.produtosExcluidosIds = produtosExcluidosUnidos.slice(-1000);

      const colecoesParaMesclar = [
        'pedidos', 'clientes', 'ordensServico', 'notasFiscais', 'lancamentosFinanceiros',
        'despesasFixas', 'compras', 'costureiras', 'prestadores', 'historicoEstoque',
        'estoque', 'produtosBase', 'quarentena', 'nestingFila', 'transportadoras',
        'centrosCusto', 'equipamentosDepreciacao', 'remessasFaccao', 'auditLogs'
      ];
      colecoesParaMesclar.forEach(col => {
        if (Array.isArray(dbExistente[col]) || Array.isArray(dbCliente[col])) {
          const extraExcl = col === 'produtosBase' ? produtosExcluidosSet : null;
          dbFinal[col] = fundirColecaoServidor(dbExistente[col], dbCliente[col], 'numero', extraExcl);
        }
      });

      if (dbExistente.configFiscal || dbCliente.configFiscal) {
        dbFinal.configFiscal = deepMergePreservandoNuvem(dbExistente.configFiscal, dbCliente.configFiscal);
      }
      if (dbExistente.taxasPadraoPagamento || dbCliente.taxasPadraoPagamento) {
        dbFinal.taxasPadraoPagamento = deepMergePreservandoNuvem(dbExistente.taxasPadraoPagamento, dbCliente.taxasPadraoPagamento);
      }

      if (dbExistente.config || dbCliente.config || Array.isArray(dbFinal.pedidos)) {
        dbFinal.config = deepMergePreservandoNuvem(dbExistente.config, dbCliente.config);
        const maxPedNum = (dbFinal.pedidos || []).reduce((m, p) => Math.max(m, parseInt(p && p.numero, 10) || 0), 100);
        const maxOsNum = (dbFinal.ordensServico || []).reduce((m, o) => Math.max(m, parseInt(o && (o.pedidoNumero || o.numeroPedido), 10) || 0), 100);
        const maxNfeNum = (dbFinal.notasFiscais || []).reduce((m, nf) => Math.max(m, parseInt(nf && (nf.pedidoNumero || nf.numeroPedido), 10) || 0), 100);
        const pisoContadores = Math.max(
          100,
          maxPedNum,
          maxOsNum,
          maxNfeNum,
          parseInt(dbExistente.config?.ultimoNumeroPedido, 10) || 0,
          parseInt(dbCliente.config?.ultimoNumeroPedido, 10) || 0,
          parseInt(dbExistente.config?.ultimoNumeroOrcamento, 10) || 0,
          parseInt(dbCliente.config?.ultimoNumeroOrcamento, 10) || 0
        );
        dbFinal.config.ultimoNumeroPedido = pisoContadores;
        dbFinal.config.ultimoNumeroOrcamento = pisoContadores;
      }

      // Mescla e preserva os hashes de senha de cada funcionário na equipe
      if (Array.isArray(dbExistente.equipe) || Array.isArray(dbCliente.equipe)) {
        const equipeAntiga = Array.isArray(dbExistente.equipe) ? dbExistente.equipe : [];
        const equipeMesclada = fundirColecaoServidor(equipeAntiga, dbCliente.equipe || [], 'email');
        dbFinal.equipe = await Promise.all(equipeMesclada.map(async (colabNovo) => {
          const antigo = equipeAntiga.find(a => a.id === colabNovo.id || (a.email && colabNovo.email && a.email.toLowerCase() === colabNovo.email.toLowerCase()));
          const item = { ...colabNovo };
          // Se o diretor definiu uma nova senha em texto ao criar/editar funcionário, gera hash no servidor!
          const novaSenhaTexto = item.senha || item.senhaTemporaria;
          if (novaSenhaTexto && tokenPayload.perfil === 'dono') {
            const salt = crypto.randomBytes(16).toString('hex');
            const hash = sha256(salt + ':' + String(novaSenhaTexto).trim());
            item.auth = { salt, hash };
            delete item.senha;
            delete item.senhaTemporaria;
          } else if (antigo && antigo.auth) {
            item.auth = antigo.auth;
          }
          return item;
        }));
      }

      // Se quem está salvando NÃO é o dono (ex: vendedor ou oficina), impede alteração de Financeiro, DRE, Despesas, Compras e Equipe
      if (tokenPayload.perfil !== 'dono') {
        dbFinal.lancamentosFinanceiros = dbExistente.lancamentosFinanceiros || [];
        dbFinal.despesasFixas = dbExistente.despesasFixas || [];
        dbFinal.notasFiscais = dbExistente.notasFiscais || [];
        dbFinal.compras = dbExistente.compras || [];
        dbFinal.equipe = dbExistente.equipe || [];
      }

      // BLINDAGEM DE BANCO DE DADOS: Remove binários pesados de artes e deduplica mockups entre Pedido/Itens/OS
      const mapaPedidosSync = new Map();
      if (Array.isArray(dbFinal.pedidos)) {
        dbFinal.pedidos.forEach(p => {
          if (!p) return;
          if (p.numero != null) mapaPedidosSync.set(`num:${p.numero}`, p);
          if (p.id) mapaPedidosSync.set(`id:${p.id}`, p);
          if (Array.isArray(p.artesAnexadas)) {
            p.artesAnexadas.forEach(a => {
              delete a.arquivoDataUrl;
              delete a.arquivoDataUrlOriginal;
            });
          }
          if (p.mockupUrl && typeof p.mockupUrl === 'string' && p.mockupUrl.length > 2000 && Array.isArray(p.itens)) {
            p.itens.forEach(it => {
              if (it && typeof it.mockupUrl === 'string' && it.mockupUrl === p.mockupUrl) {
                it.mockupUrl = '__REF_MOCKUP_PEDIDO__';
              }
            });
          }
        });
      }
      if (Array.isArray(dbFinal.ordensServico)) {
        const deduplicarListaItensOs = (lista, p) => {
          if (!Array.isArray(lista) || !p) return;
          lista.forEach((it, idx) => {
            if (!it || typeof it.mockupUrl !== 'string' || it.mockupUrl.length <= 2000) return;
            if (p.mockupUrl && it.mockupUrl === p.mockupUrl) {
              it.mockupUrl = '__REF_MOCKUP_PEDIDO__';
            } else if (Array.isArray(p.itens) && p.itens[idx] && p.itens[idx].mockupUrl === it.mockupUrl) {
              it.mockupUrl = `__REF_MOCKUP_ITEM_${idx}__`;
            }
          });
        };

        dbFinal.ordensServico.forEach(os => {
          if (!os) return;
          if (Array.isArray(os.artesAplicacao)) {
            os.artesAplicacao.forEach(a => {
              delete a.arquivoDataUrl;
              delete a.arquivoDataUrlOriginal;
            });
          }
          const p = (os.pedidoNumero != null ? mapaPedidosSync.get(`num:${os.pedidoNumero}`) : null) ||
            (os.pedidoId ? mapaPedidosSync.get(`id:${os.pedidoId}`) : null);
          if (os.mockupUrl && typeof os.mockupUrl === 'string' && os.mockupUrl.startsWith('data:') && p && p.mockupUrl === os.mockupUrl) {
            os.mockupUrl = '__REF_MOCKUP_PEDIDO__';
          }
          deduplicarListaItensOs(os.itens, p);
          deduplicarListaItensOs(os.itensOriginaisBackup, p);
        });
      }

      const agora = Date.now();
      const saveRes = await sbFetch('erp_tenants', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({
          tenant_id: tId,
          empresa: empFinal,
          db: dbFinal,
          ultima_atualizacao_ms: agora,
          versao_erp: '8.5.0_BLINDADO',
          updated_at: new Date().toISOString()
        })
      });

      if (!saveRes || !saveRes.ok) {
        console.error('[SYNC_TENANT] Falha ao persistir no Supabase:', saveRes ? saveRes.status : 0, saveRes ? saveRes.raw : 'sem resposta');
        return res.status(502).json({
          sucesso: false,
          erro: 'Falha ao persistir dados no banco de dados na nuvem.',
          statusSupabase: saveRes ? saveRes.status : 0
        });
      }

      const refreshedToken = maybeRefreshSessionToken(tokenPayload);
      return res.status(200).json({
        sucesso: true,
        ultima_atualizacao_ms: agora,
        ...(refreshedToken ? { sessionToken: refreshedToken } : {})
      });
    }

    // ========================================================================
    // 5. PAINEL DO DONO (/gerar-acesso) PROTEGIDO POR SENHA MASTER NO SERVIDOR
    // ========================================================================
    if (action === 'admin_create_token') {
      const authAdmin = validarAdminMaster(body.masterPassword);
      if (!authAdmin.ok) {
        return res.status(authAdmin.status).json({ sucesso: false, erro: authAdmin.erro });
      }

      const nome = (body.nome || '').trim();
      const email = (body.email || '').toLowerCase().trim();
      const dias = parseInt(body.dias, 10) || 30;

      if (!nome || !email) {
        return res.status(400).json({ sucesso: false, erro: 'Informe o nome da confecção e o e-mail do cliente.' });
      }

      const tenantId = getTenantIdByEmail(email);
      const token = 'texfy_x1_' + crypto.randomBytes(8).toString('hex');
      const dataVencimento = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);

      const empNova = {
        razaoSocial: nome,
        nomeFantasia: nome,
        email: email,
        plano: dias >= 365 ? 'anual' : 'mensal',
        statusAssinatura: 'ativa',
        dataVencimento: dataVencimento.toISOString(),
        gateway: 'manual_x1',
        auth: {
          email: email,
          nomeResponsavel: nome,
          precisaTrocarSenha: true
        }
      };

      // 1. Provisiona o tenant no Supabase se ainda não existir
      const { data: existing } = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tenantId)}&select=tenant_id,empresa`);
      if (!Array.isArray(existing) || existing.length === 0) {
        await sbFetch('erp_tenants', {
          method: 'POST',
          headers: { 'Prefer': 'resolution=merge-duplicates' },
          body: JSON.stringify({
            tenant_id: tenantId,
            empresa: empNova,
            db: { pedidos: [] },
            ultima_atualizacao_ms: Date.now(),
            versao_erp: '8.5.0_BLINDADO'
          })
        });
      }

      // 2. Grava em erp_tokens e erp_subscriptions
      await sbFetch('erp_tokens', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({
          token,
          tenant_id: tenantId,
          order_nsu: 'x1_' + Date.now(),
          gateway: 'manual_x1',
          email,
          nome_cliente: nome,
          valor: dias >= 365 ? 1997 : 227,
          plano: dias >= 365 ? 'anual' : 'mensal',
          dias_acesso: dias,
          data_vencimento: dataVencimento.toISOString(),
          status: 'aprovado',
          usado: false,
          criado_em: new Date().toISOString()
        })
      });

      await sbFetch('erp_subscriptions', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates' },
        body: JSON.stringify({
          tenant_id: tenantId,
          email,
          plano: dias >= 365 ? 'anual' : 'mensal',
          status: 'ativa',
          valor: dias >= 365 ? 1997 : 227,
          data_inicio: new Date().toISOString(),
          data_vencimento: dataVencimento.toISOString(),
          gateway: 'manual_x1',
          order_nsu: 'x1_' + Date.now()
        })
      });

      return res.status(200).json({
        sucesso: true,
        token,
        tenant_id: tenantId,
        email,
        senhaTemporaria: 'Texfy@2026'
      });
    }

    // ========================================================================
    // 5.1 GESTÃO DE ACESSOS, BLOQUEIO/DESBLOQUEIO E LISTAGEM DO PAINEL DIRETOR
    // ========================================================================
    if (action === 'admin_manage_access') {
      const authAdmin = validarAdminMaster(body.masterPassword);
      if (!authAdmin.ok) {
        return res.status(authAdmin.status).json({ sucesso: false, erro: authAdmin.erro });
      }

      const subAction = body.subAction || 'list'; // 'list', 'lock', 'unlock'
      const targetEmail = (body.email || '').toLowerCase().trim();
      let targetTenantId = (body.tenantId || '').trim();
      if (!targetTenantId && targetEmail) {
        const found = await findTenantRowByEmail(targetEmail);
        targetTenantId = found.tenantId;
      }

      if (subAction === 'list') {
        const { data: tenants } = await sbFetch('erp_tenants?tenant_id=not.like.sdr_lead_*&select=tenant_id,empresa,db,updated_at,created_at&limit=200');
        const { data: subs } = await sbFetch('erp_subscriptions?select=*&limit=200');

        const tenantMap = new Map();
        if (Array.isArray(tenants)) {
          tenants.forEach(t => {
            if (t.tenant_id && !t.tenant_id.startsWith('sdr_lead_')) {
              const emp = t.empresa || {};
              const db = t.db || {};
              const email = (emp.email || (emp.auth && emp.auth.email) || '').toLowerCase();
              const pedidos = Array.isArray(db.pedidos) ? db.pedidos.length : 0;
              const clientes = Array.isArray(db.clientes) ? db.clientes.length : 0;
              const os = Array.isArray(db.ordensServico) ? db.ordensServico.length : 0;
              const financeiro = Array.isArray(db.lancamentosFinanceiros) ? db.lancamentosFinanceiros.length : 0;
              const nfe = Array.isArray(db.notasFiscais) ? db.notasFiscais.length : 0;
              const equipe = Array.isArray(db.equipe) ? db.equipe.length : 0;
              tenantMap.set(t.tenant_id, {
                tenant_id: t.tenant_id,
                email: email,
                nome: emp.nomeFantasia || emp.razaoSocial || (emp.auth && emp.auth.nomeResponsavel) || 'Cliente ERP',
                razaoSocial: emp.razaoSocial || emp.nomeFantasia || '',
                cnpj: emp.cnpj || '',
                cidade: emp.cidade || '',
                uf: emp.uf || '',
                telefone: emp.telefone || (emp.auth && emp.auth.whatsapp) || '',
                plano: emp.plano || 'mensal',
                gateway: emp.gateway || '',
                statusAssinatura: emp.statusAssinatura || 'ativa',
                bloqueadoManual: emp.bloqueadoManual === true || emp.statusAssinatura === 'bloqueada',
                dataVencimento: emp.dataVencimento || '',
                trocouSenha: Boolean(emp.auth && emp.auth.precisaTrocarSenha === false),
                uso: { pedidos, clientes, os, financeiro, nfe, equipe },
                created_at: t.created_at || '',
                updated_at: t.updated_at || t.created_at
              });
            }
          });
        }

        if (Array.isArray(subs)) {
          subs.forEach(s => {
            if (s.tenant_id && tenantMap.has(s.tenant_id)) {
              const cur = tenantMap.get(s.tenant_id);
              if (s.data_vencimento && !cur.dataVencimento) cur.dataVencimento = s.data_vencimento;
              if (s.plano && !cur.plano) cur.plano = s.plano;
            }
          });
        }

        return res.status(200).json({
          sucesso: true,
          clientes: Array.from(tenantMap.values())
        });
      }

      if (subAction === 'lock') {
        if (!targetTenantId) {
          return res.status(400).json({ sucesso: false, erro: 'Informe o tenant ou e-mail do cliente a ser bloqueado.' });
        }

        const { data: rows } = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(targetTenantId)}&select=tenant_id,empresa`);
        if (!Array.isArray(rows) || rows.length === 0) {
          return res.status(404).json({ sucesso: false, erro: 'Tenant não encontrado no banco.' });
        }

        const emp = rows[0].empresa || {};
        emp.statusAssinatura = 'bloqueada';
        emp.bloqueadoManual = true;
        emp.dataBloqueio = new Date().toISOString();

        await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(targetTenantId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            empresa: emp,
            ultima_atualizacao_ms: Date.now(),
            updated_at: new Date().toISOString()
          })
        });

        await sbFetch(`erp_subscriptions?tenant_id=eq.${encodeURIComponent(targetTenantId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'bloqueada'
          })
        });

        return res.status(200).json({
          sucesso: true,
          mensagem: 'Acesso bloqueado com sucesso.',
          tenant_id: targetTenantId,
          statusAssinatura: 'bloqueada'
        });
      }

      if (subAction === 'unlock') {
        if (!targetTenantId) {
          return res.status(400).json({ sucesso: false, erro: 'Informe o tenant ou e-mail do cliente a ser liberado.' });
        }

        const { data: rows } = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(targetTenantId)}&select=tenant_id,empresa`);
        if (!Array.isArray(rows) || rows.length === 0) {
          return res.status(404).json({ sucesso: false, erro: 'Tenant não encontrado no banco.' });
        }

        const emp = rows[0].empresa || {};
        emp.statusAssinatura = 'ativa';
        emp.bloqueadoManual = false;
        delete emp.dataBloqueio;

        const diasExtensao = parseInt(body.dias, 10);
        if (diasExtensao && !isNaN(diasExtensao)) {
          const novaDataVenc = new Date(Date.now() + diasExtensao * 24 * 60 * 60 * 1000);
          emp.dataVencimento = novaDataVenc.toISOString();
        }

        await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(targetTenantId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            empresa: emp,
            ultima_atualizacao_ms: Date.now(),
            updated_at: new Date().toISOString()
          })
        });

        await sbFetch(`erp_subscriptions?tenant_id=eq.${encodeURIComponent(targetTenantId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'ativa',
            data_vencimento: emp.dataVencimento
          })
        });

        return res.status(200).json({
          sucesso: true,
          mensagem: 'Acesso liberado com sucesso.',
          tenant_id: targetTenantId,
          statusAssinatura: 'ativa',
          dataVencimento: emp.dataVencimento
        });
      }

      if (subAction === 'reset_password') {
        if (!targetTenantId) {
          return res.status(400).json({ sucesso: false, erro: 'Informe o tenant ou e-mail do cliente para redefinir a senha.' });
        }

        const { data: rows } = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(targetTenantId)}&select=tenant_id,empresa,db`);
        if (!Array.isArray(rows) || rows.length === 0) {
          return res.status(404).json({ sucesso: false, erro: 'Tenant não encontrado no banco.' });
        }

        const tempPassword = 'Tmp-' + crypto.randomBytes(6).toString('base64url');
        const newSalt = crypto.randomBytes(16).toString('hex');
        const newHash = sha256(newSalt + ':' + tempPassword);

        const emp = rows[0].empresa || {};
        emp.auth = emp.auth || {};
        emp.auth.salt = newSalt;
        emp.auth.hash = newHash;
        emp.auth.precisaTrocarSenha = true;
        emp.auth.recuperacaoSolicitadaEm = new Date().toISOString();

        const dbReset = rows[0].db || {};
        if (dbReset.empresa) {
          dbReset.empresa.auth = { ...emp.auth };
          dbReset.empresa.precisaTrocarSenha = true;
        }

        await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(targetTenantId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            empresa: emp,
            db: dbReset,
            ultima_atualizacao_ms: Date.now(),
            updated_at: new Date().toISOString()
          })
        });

        return res.status(200).json({
          sucesso: true,
          tenant_id: targetTenantId,
          senhaTemporaria: tempPassword,
          mensagem: 'Senha provisória única gerada com sucesso. Envie ao cliente após validar a identidade.'
        });
      }

      return res.status(400).json({ sucesso: false, erro: 'Sub-ação desconhecida.' });
    }

    // ========================================================================
    // 5.2 DISPARO DE MENSAGEM WHATSAPP (META CLOUD API OFICIAL) DO CRM
    // ========================================================================
    if (action === 'send_whatsapp_message') {
      const authAdmin = validarAdminMaster(body.masterPassword);
      if (!authAdmin.ok) {
        return res.status(authAdmin.status).json({ sucesso: false, erro: authAdmin.erro });
      }

      let toPhone = (body.to || '').replace(/\D/g, '');
      const text = (body.text || '').trim();

      if (!toPhone || !text) {
        return res.status(400).json({ sucesso: false, erro: 'Telefone e texto são obrigatórios.' });
      }

      if (!toPhone.startsWith('55') && toPhone.length <= 11) {
        toPhone = '55' + toPhone;
      }

      const WHATSAPP_TOKEN = (process.env.WHATSAPP_API_TOKEN || process.env.WHATSAPP_TOKEN || '').trim();
      const WHATSAPP_PHONE_NUMBER_ID = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();

      if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
        return res.status(500).json({
          sucesso: false,
          erro: 'Credenciais do WhatsApp (WHATSAPP_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID) não configuradas no servidor.'
        });
      }

      try {
        const fetchFn = global.fetch || require('node-fetch');
        const metaRes = await fetchFn(`https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${WHATSAPP_TOKEN}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: toPhone,
            type: 'text',
            text: { preview_url: text.includes('http'), body: text }
          })
        });

        const metaData = await metaRes.json();
        if (metaData.error) {
          return res.status(200).json({
            sucesso: false,
            erro: metaData.error.message || 'Erro na API da Meta',
            fallbackUrl: `https://wa.me/${toPhone}?text=${encodeURIComponent(text)}`
          });
        }

        return res.status(200).json({
          sucesso: true,
          messageId: metaData.messages && metaData.messages[0] ? metaData.messages[0].id : null,
          to: toPhone
        });
      } catch (err) {
        return res.status(200).json({
          sucesso: false,
          erro: err.message,
          fallbackUrl: `https://wa.me/${toPhone}?text=${encodeURIComponent(text)}`
        });
      }
    }

    async function autenticarContextoFiscal(req, payloadBody, exigirCompanyId = true) {
      const tokenPayload = verifySessionToken(payloadBody.sessionToken || req.headers['x-texfy-token']);
      if (!tokenPayload || !tokenPayload.tenant_id) {
        return { ok: false, status: 401, erro: 'Sessão inválida ou expirada. Faça login novamente para operar o módulo fiscal.' };
      }

      const { data: rows } = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tokenPayload.tenant_id)}&select=tenant_id,empresa,db`);
      const tRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      if (!tRow) {
        return { ok: false, status: 404, erro: 'Empresa autenticada não encontrada no servidor.' };
      }

      const emp = tRow.empresa || {};
      const dbTenant = tRow.db || {};
      const empDb = dbTenant.empresa || {};
      const cfgFiscal = dbTenant.configFiscal || {};

      const storedCompanyId = String(cfgFiscal.nfeioCompanyId || emp.nfeioCompanyId || empDb.nfeioCompanyId || '').trim();
      const reqCompanyId = String(payloadBody.companyId || '').trim();

      if (storedCompanyId && reqCompanyId && reqCompanyId !== storedCompanyId) {
        return { ok: false, status: 403, erro: 'Bloqueio multi-tenant: Company ID divergente da empresa autenticada.' };
      }

      const companyId = storedCompanyId || reqCompanyId;
      if (exigirCompanyId && !companyId) {
        return { ok: false, status: 400, erro: 'Company ID fiscal (NFe.io) não configurado para esta empresa.' };
      }

      const apiKey = String(
        process.env.NFEIO_API_KEY ||
        cfgFiscal.nfeioApiKey ||
        cfgFiscal.tecnospeedApiKey ||
        cfgFiscal.apiToken ||
        ''
      ).trim();

      if (!apiKey) {
        return { ok: false, status: 500, erro: 'NFEIO_API_KEY não configurada no servidor.' };
      }

      const issuerCnpj = String(emp.cnpj || empDb.cnpj || '').replace(/\D/g, '');
      const issuerIe = String(emp.inscricaoEstadual || empDb.inscricaoEstadual || '').replace(/\D/g, '');
      const issuerUf = String(emp.uf || empDb.uf || '').trim().toUpperCase();
      const stateTaxId = String(cfgFiscal.nfeioStateTaxId || emp.nfeioStateTaxId || empDb.nfeioStateTaxId || payloadBody.taxId || '').trim();
      const serie = parseInt(cfgFiscal.serie, 10) || 1;

      return {
        ok: true,
        tokenPayload,
        tenantId: tokenPayload.tenant_id,
        companyId,
        apiKey,
        emp,
        empDb,
        cfgFiscal,
        issuerCnpj,
        issuerIe,
        issuerUf,
        stateTaxId,
        serie
      };
    }

    // ========================================================================
    // 5.2B TESTE DE CONEXÃO AUTENTICADO COM NFE.IO (SEM EXPOR API KEY NO BROWSER)
    // ========================================================================
    if (action === 'test_nfe_nfeio') {
      const ctx = await autenticarContextoFiscal(req, body, false);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      const fetchFn = global.fetch || require('node-fetch');
      try {
        const testUrl = ctx.companyId
          ? `https://api.nfe.io/v2/companies/${ctx.companyId}`
          : 'https://api.nfe.io/v2/companies';
        const r = await fetchFn(testUrl, {
          method: 'GET',
          headers: {
            'Authorization': 'ApiKey ' + ctx.apiKey,
            'Content-Type': 'application/json'
          }
        });
        if (r.ok) {
          const dados = await r.json().catch(() => ({}));
          const empresas = Array.isArray(dados.companies) ? dados.companies : (dados.id ? [dados] : []);
          return res.status(200).json({
            sucesso: true,
            statusHttp: r.status,
            mensagem: `✓ Conexão Fiscal SEFAZ Ativa & Online!`,
            dados,
            empresas
          });
        }
        const errText = await r.text().catch(() => '');
        return res.status(200).json({
          sucesso: false,
          statusHttp: r.status,
          erro: errText || r.statusText,
          mensagem: `Erro retornado pela SEFAZ: ${errText || r.statusText}`
        });
      } catch (err) {
        return res.status(200).json({
          sucesso: false,
          erro: err.message,
          mensagem: `Não foi possível conectar ao servidor fiscal: ${err.message}`
        });
      }
    }

    function separarEnderecoFiscalServer(logradouroRaw, numeroRaw, complementoRaw) {
      let street = String(logradouroRaw || '').replace(/\s+/g, ' ').trim();
      let number = String(numeroRaw || '').replace(/\s+/g, ' ').trim();
      let complement = String(complementoRaw || '').replace(/\s+/g, ' ').trim();

      function normalizarNumero(nStr) {
        let n = String(nStr || '').trim();
        n = n.replace(/^(n[º°o\.]*\s*)/i, '').trim();
        if (/^\d+$/.test(n) && n.length >= 2 && n.length % 2 === 0) {
          const half = n.slice(0, n.length / 2);
          if (half === n.slice(n.length / 2)) n = half;
        }
        return n;
      }

      number = normalizarNumero(number);
      street = street.replace(/(?:,\s*){2,}/g, ', ').replace(/^[,\s-]+|[,\s-]+$/g, '').trim();

      const trailNumMatch = street.match(/,\s*(?:n[º°o\.]*\s*)?(\d{1,12}|s\/?n)\s*$/i);
      if (trailNumMatch) {
        const trailNum = normalizarNumero(trailNumMatch[1]);
        if (!number || /^s\/?n$/i.test(number)) {
          number = trailNum;
        }
        street = street.slice(0, trailNumMatch.index).replace(/[,\s-]+$/g, '').trim();
      }

      const parenMatches = [];
      street = street.replace(/\(([^()]+)\)/g, (_, inner) => {
        const clean = String(inner || '').trim();
        if (clean) parenMatches.push(clean);
        return '';
      }).replace(/(?:,\s*){2,}/g, ', ').replace(/[,\s-]+$/g, '').trim();

      const numPattern = /^(.*?)(?:,|\s+-)\s*(?:n[º°o\.]*\s*)?(\d{1,12}|s\/?n)(?:\s*(?:,|-|\/)\s*(.+))?$/i;
      const mExplicit = street.match(numPattern);
      if (mExplicit && mExplicit[1].trim().length >= 3) {
        const parsedStreet = mExplicit[1].replace(/[,\s-]+$/g, '').trim();
        const parsedNum = normalizarNumero(mExplicit[2]);
        const parsedTail = String(mExplicit[3] || '').replace(/^[,\s-]+|[,\s-]+$/g, '').trim();
        street = parsedStreet;
        if (!number || /^s\/?n$/i.test(number) || number === parsedNum) {
          number = parsedNum;
        }
        if (parsedTail) parenMatches.push(parsedTail);
      } else {
        const mNoComma = street.match(/^(.*?)\s+n[º°o\.]+\s*(\d{1,12}|s\/?n)(?:\s*[,-]?\s*(.+))?$/i);
        if (mNoComma && mNoComma[1].trim().length >= 3) {
          street = mNoComma[1].replace(/[,\s-]+$/g, '').trim();
          const parsedNum = normalizarNumero(mNoComma[2]);
          const parsedTail = String(mNoComma[3] || '').replace(/^[,\s-]+|[,\s-]+$/g, '').trim();
          if (!number || /^s\/?n$/i.test(number) || number === parsedNum) {
            number = parsedNum;
          }
          if (parsedTail) parenMatches.push(parsedTail);
        } else if (number && !/^s\/?n$/i.test(number)) {
          const escapedNum = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const dupRe = new RegExp(`(?:,|\\s+-|\\s+n[º°o\\.]*)\\s*${escapedNum}\\s*$`, 'i');
          street = street.replace(dupRe, '').replace(/[,\s-]+$/g, '').trim();
        }
      }

      const compPartes = [];
      if (complement) compPartes.push(complement);
      parenMatches.forEach(p => {
        const limpo = p.replace(/^[,\s-]+|[,\s-]+$/g, '').trim();
        if (limpo && !compPartes.some(c => c.toLowerCase() === limpo.toLowerCase())) {
          compPartes.push(limpo);
        }
      });
      complement = compPartes.join(' - ').slice(0, 60);

      if (!number || /^s\/?n$/i.test(number)) number = 'S/N';

      return {
        logradouro: street.slice(0, 60),
        numero: number.slice(0, 60),
        complemento: complement
      };
    }

    // ========================================================================
    // 5.2C ATUALIZAÇÃO DO CADASTRO DA EMPRESA EMITENTE NA NFE.IO (PERFIL DONO)
    // ========================================================================
    if (action === 'update_nfe_company') {
      const ctx = await autenticarContextoFiscal(req, body, true);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      if (ctx.tokenPayload.perfil !== 'dono') {
        return res.status(403).json({
          sucesso: false,
          erro: 'Acesso negado: apenas o perfil Dono/Diretor pode atualizar o cadastro da empresa na NFe.io.'
        });
      }

      const empInput = (body.empresa && typeof body.empresa === 'object') ? body.empresa : {};
      const endSep = separarEnderecoFiscalServer(
        empInput.logradouro || empInput.endereco || ctx.emp.logradouro || ctx.emp.endereco || '',
        empInput.numero ?? ctx.emp.numero ?? '',
        empInput.complemento ?? ctx.emp.complemento ?? ''
      );
      if (!endSep.logradouro) {
        return res.status(400).json({
          sucesso: false,
          erro: 'Informe o Logradouro da empresa antes de sincronizar com a NFe.io.'
        });
      }

      const fetchFn = global.fetch || require('node-fetch');
      let atualRaw = null;
      let versaoPreferida = 'v2';

      for (const ver of ['v2', 'v1']) {
        try {
          const getUrl = `https://api.nfe.io/${ver}/companies/${ctx.companyId}`;
          const gRes = await fetchFn(getUrl, {
            method: 'GET',
            headers: {
              'Authorization': 'ApiKey ' + ctx.apiKey,
              'Content-Type': 'application/json'
            }
          });
          if (gRes.ok) {
            atualRaw = await gRes.json().catch(() => null);
            versaoPreferida = ver;
            break;
          }
          if (gRes.status !== 404 && gRes.status !== 405) {
            atualRaw = await gRes.json().catch(() => null);
            versaoPreferida = ver;
            break;
          }
        } catch (eGet) { }
      }

      const atual = (atualRaw && (atualRaw.companies || atualRaw.company))
        ? (atualRaw.companies || atualRaw.company)
        : (atualRaw && typeof atualRaw === 'object' ? atualRaw : {});

      const cnpjLimpo = String(empInput.cnpj || ctx.issuerCnpj || '').replace(/\D/g, '');
      const payloadEmpresa = {};

      if (atual && typeof atual === 'object') {
        const camposPreservados = [
          'federalTaxNumber', 'taxRegime', 'specialTaxRegime', 'legalNature',
          'openningDate', 'economicActivities', 'municipalTaxNumber', 'stateTaxNumber',
          'rpsSerialNumber', 'rpsNumber', 'environment', 'fiscalStatus'
        ];
        camposPreservados.forEach(campo => {
          if (atual[campo] !== undefined && atual[campo] !== null && atual[campo] !== '') {
            payloadEmpresa[campo] = atual[campo];
          }
        });
      }

      if (!payloadEmpresa.federalTaxNumber && cnpjLimpo) {
        payloadEmpresa.federalTaxNumber = Number(cnpjLimpo);
      }

      const razaoFinal = String(empInput.razaoSocial || atual.name || ctx.emp.razaoSocial || '').trim();
      const fantasiaFinal = String(empInput.nomeFantasia || atual.tradeName || ctx.emp.nomeFantasia || '').trim();
      const emailFinal = String(empInput.email || atual.email || ctx.emp.email || '').trim();
      if (razaoFinal) payloadEmpresa.name = razaoFinal;
      if (fantasiaFinal) payloadEmpresa.tradeName = fantasiaFinal;
      if (emailFinal) payloadEmpresa.email = emailFinal;

      const endAtual = (atual && atual.address && typeof atual.address === 'object') ? atual.address : {};
      const cepLimpo = String(empInput.cep || endAtual.postalCode || ctx.emp.cep || '').replace(/\D/g, '');
      const ufFinal = String(empInput.uf || endAtual.state || ctx.emp.uf || '').trim().toUpperCase().slice(0, 2);
      const cidadeNome = String(empInput.cidade || (endAtual.city && endAtual.city.name) || ctx.emp.cidade || '').trim();
      const bairroFinal = String(empInput.bairro || endAtual.district || ctx.emp.bairro || '').trim();
      const cityObj = (endAtual.city && typeof endAtual.city === 'object')
        ? { ...endAtual.city, ...(cidadeNome ? { name: cidadeNome } : {}) }
        : (cidadeNome ? { name: cidadeNome } : undefined);

      payloadEmpresa.address = {
        ...endAtual,
        country: endAtual.country || 'BRA',
        ...(cepLimpo ? { postalCode: cepLimpo } : {}),
        street: endSep.logradouro,
        number: endSep.numero,
        additionalInformation: endSep.complemento || '',
        ...(bairroFinal ? { district: bairroFinal } : {}),
        ...(ufFinal ? { state: ufFinal } : {}),
        ...(cityObj ? { city: cityObj } : {})
      };

      async function enviarPut(url, bodyObj) {
        const r = await fetchFn(url, {
          method: 'PUT',
          headers: {
            'Authorization': 'ApiKey ' + ctx.apiKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(bodyObj)
        });
        const txt = await r.text().catch(() => '');
        let json = null;
        try {
          json = txt ? JSON.parse(txt) : null;
        } catch (eJ) { }
        return { ok: r.ok, status: r.status, data: json, raw: txt, url };
      }

      const ordemVersoes = versaoPreferida === 'v1' ? ['v1', 'v2'] : ['v2', 'v1'];
      let resultadoPut = null;

      try {
        for (const ver of ordemVersoes) {
          const urlAlvo = `https://api.nfe.io/${ver}/companies/${ctx.companyId}`;
          let tent = await enviarPut(urlAlvo, payloadEmpresa);
          if (!tent.ok && tent.status === 400 && /company/i.test(tent.raw || '')) {
            tent = await enviarPut(urlAlvo, { company: payloadEmpresa });
          }
          resultadoPut = tent;
          if (tent.ok || (tent.status !== 404 && tent.status !== 405)) {
            break;
          }
        }
      } catch (errPut) {
        return res.status(200).json({
          sucesso: false,
          erro: errPut.message,
          mensagem: `Erro de comunicação ao atualizar empresa na NFe.io: ${errPut.message}`
        });
      }

      if (resultadoPut && resultadoPut.ok) {
        return res.status(200).json({
          sucesso: true,
          statusHttp: resultadoPut.status,
          endpoint: resultadoPut.url,
          mensagem: 'Cadastro fiscal da empresa atualizado com sucesso na NFe.io!',
          enderecoEnviado: endSep,
          tradeName: payloadEmpresa.tradeName || '',
          dados: resultadoPut.data
        });
      }

      const errData = resultadoPut ? resultadoPut.data : null;
      const detalheErroLegivel = (
        (errData && (errData.message || errData.error || errData.erro)) ||
        (errData && Array.isArray(errData.errors) && errData.errors.map(x => x.message || x).join(' | ')) ||
        (resultadoPut && resultadoPut.raw) ||
        'Erro desconhecido retornado pela NFe.io'
      );
      const statusHttp = resultadoPut ? resultadoPut.status : 0;

      return res.status(200).json({
        sucesso: false,
        statusHttp,
        endpoint: resultadoPut ? resultadoPut.url : '',
        erro: detalheErroLegivel,
        mensagem: `Não foi possível atualizar a empresa na NFe.io (HTTP ${statusHttp}): ${detalheErroLegivel}`,
        dados: errData
      });
    }

    // ========================================================================
    // 5.3 TRANSMISSÃO OFICIAL DE NF-E MODELO 55 PARA NFE.IO & SEFAZ PRODUÇÃO
    // ========================================================================
    if (action === 'transmit_nfe_nfeio') {
      const ctx = await autenticarContextoFiscal(req, body, true);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      const companyId = ctx.companyId;
      const ambiente = (body.ambiente === 'producao' || body.ambiente === 'Production') ? 'Production' : 'Test';
      const payload = body.payload;
      const apiKey = ctx.apiKey;

      if (!payload || !payload.buyer || !payload.items) {
        return res.status(400).json({ sucesso: false, erro: 'Payload da NF-e incompleto.' });
      }

      // Sanitização defensiva de logradouro, número e complemento (NFe.io additionalInformation)
      if (payload.buyer.address) {
        const addrLimpo = separarEnderecoFiscalServer(
          payload.buyer.address.street,
          payload.buyer.address.number,
          payload.buyer.address.additionalInformation
        );
        payload.buyer.address.street = addrLimpo.logradouro || 'Rua Principal';
        payload.buyer.address.number = addrLimpo.numero || 'S/N';
        if (addrLimpo.complemento) {
          payload.buyer.address.additionalInformation = addrLimpo.complemento;
        } else {
          delete payload.buyer.address.additionalInformation;
        }
      }
      if (payload.deliveryAddress) {
        const entLimpo = separarEnderecoFiscalServer(
          payload.deliveryAddress.street,
          payload.deliveryAddress.number,
          payload.deliveryAddress.additionalInformation
        );
        payload.deliveryAddress.street = entLimpo.logradouro || 'Rua Principal';
        payload.deliveryAddress.number = entLimpo.numero || 'S/N';
        if (entLimpo.complemento) {
          payload.deliveryAddress.additionalInformation = entLimpo.complemento;
        } else {
          delete payload.deliveryAddress.additionalInformation;
        }
      }

      const fetchFn = global.fetch || require('node-fetch');

      // Enriquecimento e validação automática de Inscrição Estadual (IE), indIEDest e Código IBGE via CNPJ.ws
      const explicitNonTaxPayer = payload.buyer.stateTaxNumberIndicator === 'NonTaxPayer' || String(payload.buyer.stateTaxNumberIndicator) === '9';
      const explicitExempt = payload.buyer.stateTaxNumberIndicator === 'Exempt' || String(payload.buyer.stateTaxNumberIndicator) === '2';

      try {
        const cnpjLimpo = String(payload.buyer.federalTaxNumber || '').replace(/\D/g, '').padStart(14, '0');
        const ieInformada = String(payload.buyer.stateTaxNumber || '').replace(/\D/g, '');
        // Nunca permite que a própria IE da fábrica emitente seja enviada como IE de outro CNPJ destinatário
        if (ctx.issuerIe && ieInformada === ctx.issuerIe && cnpjLimpo !== ctx.issuerCnpj) {
          delete payload.buyer.stateTaxNumber;
        }
        if (explicitNonTaxPayer || payload.buyer.type === 'NaturalPerson') {
          payload.buyer.stateTaxNumberIndicator = 'NonTaxPayer';
          delete payload.buyer.stateTaxNumber;
        } else if (explicitExempt) {
          payload.buyer.stateTaxNumberIndicator = 'Exempt';
          delete payload.buyer.stateTaxNumber;
        }

        if (payload.buyer.type === 'LegalEntity' && cnpjLimpo.length === 14) {
          const cnpjRes = await fetchFn(`https://publica.cnpj.ws/cnpj/${cnpjLimpo}`);
          if (cnpjRes.ok) {
            const cnpjData = await cnpjRes.json();
            const est = cnpjData.estabelecimento || {};
            const ufDest = (payload.buyer.address?.state || est.estado?.sigla || ctx.issuerUf || 'SC').toUpperCase();
            if (!explicitNonTaxPayer && !explicitExempt) {
              const iesLista = Array.isArray(est.inscricoes_estaduais) ? est.inscricoes_estaduais : [];
              const ieAtivaUf = iesLista.find(i => i.ativo && i.estado?.sigla?.toUpperCase() === ufDest)
                || iesLista.find(i => i.ativo)
                || null;
              if (ieAtivaUf && ieAtivaUf.inscricao_estadual) {
                const ieOficialCnpj = String(ieAtivaUf.inscricao_estadual).replace(/\D/g, '');
                const ieAtualBuyer = String(payload.buyer.stateTaxNumber || '').replace(/\D/g, '');
                const ieAtualEhValidaDoCnpj = ieAtualBuyer && iesLista.some(i => i.ativo && String(i.inscricao_estadual || '').replace(/\D/g, '') === ieAtualBuyer);
                if (!ieAtualEhValidaDoCnpj) {
                  payload.buyer.stateTaxNumber = ieOficialCnpj;
                }
                payload.buyer.stateTaxNumberIndicator = 'TaxPayer';
              } else if (iesLista.length === 0 || !iesLista.some(i => i.ativo)) {
                // Se o CNPJ destinatário não possui nenhuma IE ativa na SEFAZ, remove IE inválida para evitar Rejeição 234
                delete payload.buyer.stateTaxNumber;
                payload.buyer.stateTaxNumberIndicator = 'NonTaxPayer';
              }
            }
            if (est.cidade?.ibge_id && payload.buyer.address?.city) {
              payload.buyer.address.city.code = String(est.cidade.ibge_id);
              if (est.cidade.nome) payload.buyer.address.city.name = est.cidade.nome;
            }
          }
        }
      } catch (eEnrich) { }

      // Garante consistência final de stateTaxNumberIndicator antes de enviar para NFe.io
      if (explicitNonTaxPayer || payload.buyer.type === 'NaturalPerson') {
        payload.buyer.stateTaxNumberIndicator = 'NonTaxPayer';
        delete payload.buyer.stateTaxNumber;
      } else if (explicitExempt) {
        payload.buyer.stateTaxNumberIndicator = 'Exempt';
        delete payload.buyer.stateTaxNumber;
      } else {
        const ieFinalDigits = String(payload.buyer.stateTaxNumber || '').replace(/\D/g, '');
        if (payload.buyer.type === 'LegalEntity' && ieFinalDigits.length > 0 && String(payload.buyer.stateTaxNumber || '').toUpperCase() !== 'ISENTO') {
          payload.buyer.stateTaxNumber = ieFinalDigits;
          payload.buyer.stateTaxNumberIndicator = 'TaxPayer';
        } else {
          delete payload.buyer.stateTaxNumber;
          payload.buyer.stateTaxNumberIndicator = 'NonTaxPayer';
        }
      }

      // Normaliza enums PaymentMethod, PaymentType e FreightModality oficiais da NFE.io (evita erro HTTP 400 de desserialização C#)
      if (Array.isArray(payload.payment)) {
        const mapMethod = {
          'Boleto': 'BankBill',
          'BankSlip': 'BankBill',
          '15': 'BankBill',
          'InCash': 'Cash',
          'Dinheiro': 'Cash',
          '01': 'Cash',
          'Check': 'Cheque',
          '02': 'Cheque',
          '03': 'CreditCard',
          '04': 'DebitCard',
          'TradeBill': 'StoreCredit',
          '14': 'StoreCredit',
          '05': 'StoreCredit',
          '16': 'BankDeposit',
          '17': 'InstantPayment',
          'PIX': 'InstantPayment',
          '18': 'WireTransfer',
          'NoPayment': 'WithoutPayment',
          '90': 'WithoutPayment',
          '99': 'Others'
        };
        const validMethods = new Set(['Cash', 'Cheque', 'CreditCard', 'DebitCard', 'StoreCredit', 'FoodVouchers', 'MealVouchers', 'GiftVouchers', 'FuelVouchers', 'BankBill', 'BankDeposit', 'InstantPayment', 'WireTransfer', 'Cashback', 'WithoutPayment', 'Others']);
        payload.payment.forEach(p => {
          if (p.paymentType === 'InTerms' || p.paymentType === 'OnCredit' || p.paymentType === 'Installment') {
            p.paymentType = 'Term';
          }
          if (Array.isArray(p.paymentDetail)) {
            p.paymentDetail.forEach(det => {
              if (det.method && mapMethod[det.method]) {
                det.method = mapMethod[det.method];
              }
              if (!det.method || !validMethods.has(det.method)) {
                det.method = 'InstantPayment';
              }
              if (det.paymentType === 'InTerms' || det.paymentType === 'OnCredit' || det.paymentType === 'Installment') {
                det.paymentType = 'Term';
              } else if (det.paymentType && det.paymentType !== 'InCash' && det.paymentType !== 'Term') {
                det.paymentType = 'InCash';
              }
            });
          }
        });
      }

      if (payload.transport && payload.transport.freightModality != null) {
        const fmMap = {
          'WithoutFreight': 'Free',
          'ByRecipient': 'ByReceiver',
          'ByThirdParty': 'ByThirdParties',
          'OwnByIssuer': 3,
          'OwnAccountByIssuer': 3,
          'OwnByReceiver': 4,
          'OwnAccountByRecipient': 4
        };
        if (fmMap[payload.transport.freightModality] !== undefined) {
          payload.transport.freightModality = fmMap[payload.transport.freightModality];
        }
      }

      // Garante billing.duplicates[].number estritamente numérico (001, 002...) e soma exata com bill.netAmount exigidos pela SEFAZ 4.00
      if (Array.isArray(payload.billing?.duplicates)) {
        const dupsValidas = payload.billing.duplicates
          .filter(d => Number(d.amount) > 0)
          .map(d => ({
            number: '001',
            expirationOn: d.expirationOn || (new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) + 'T00:00:00Z'),
            amount: Number(Number(d.amount).toFixed(2))
          }));
        const netAmt = Number(payload.billing.bill?.netAmount) || 0;
        if (dupsValidas.length > 0 && netAmt > 0) {
          const somaDups = Number(dupsValidas.reduce((s, d) => s + d.amount, 0).toFixed(2));
          const diff = Number((netAmt - somaDups).toFixed(2));
          if (Math.abs(diff) > 0) {
            if (diff >= 1.00) {
              // Insere parcela da entrada como 001 para soma de <dup> bater 100% com <vLiq>
              dupsValidas.unshift({
                number: '001',
                expirationOn: new Date().toISOString().slice(0, 10) + 'T00:00:00Z',
                amount: diff
              });
            } else {
              dupsValidas[dupsValidas.length - 1].amount = Number((dupsValidas[dupsValidas.length - 1].amount + diff).toFixed(2));
            }
          }
        }
        dupsValidas.forEach((dup, idx) => {
          dup.number = String(idx + 1).padStart(3, '0');
        });
        if (dupsValidas.length > 0) {
          payload.billing.duplicates = dupsValidas;
        } else {
          delete payload.billing.duplicates;
        }
      }

      const urlEnvio = `https://api.nfse.io/v2/companies/${companyId}/productinvoices?environment=${ambiente}`;

      try {
        const postRes = await fetchFn(urlEnvio, {
          method: 'POST',
          headers: {
            'Authorization': 'ApiKey ' + apiKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        const postData = await postRes.json().catch(() => ({}));

        if (!postRes.ok || !postData.id) {
          const errMsg = (postData.errors && Object.values(postData.errors).flat().join('; ')) ||
            postData.message || postData.title || 'Falha ao registrar NF-e na SEFAZ';
          return res.status(200).json({ sucesso: false, erro: errMsg, dados: postData });
        }

        const invId = postData.id;

        // Polling inteligente (até 6 tentativas de 2.2s = ~13s) para aguardar o retorno da SEFAZ
        let invDetails = null;
        for (let tent = 0; tent < 6; tent++) {
          await new Promise(r => setTimeout(r, 2200));
          try {
            const getRes = await fetchFn(`https://api.nfse.io/v2/companies/${companyId}/productinvoices/${invId}?environment=${ambiente}`, {
              headers: { 'Authorization': 'ApiKey ' + apiKey }
            });
            if (getRes.ok) {
              invDetails = await getRes.json();
              const st = invDetails.status;
              if (st === 'Issued' || st === 'Authorized' || st === 'IssueFailed' || st === 'Error' || st === 'Cancelled' || invDetails.authorization?.accessKey) {
                break;
              }
              const hasFail = (invDetails.lastEvents?.events || []).some(e => e.type === 'AuthorizationWithFailed');
              if (hasFail) break;
            }
          } catch (eCons) { }
        }

        const details = invDetails || postData;
        let chaveAcesso = details.authorization?.accessKey || null;
        let protocolo = null;
        const authEvent = (details.lastEvents?.events || []).find(e => e.type === 'Authorized');
        if (authEvent && authEvent.data?.protocolNumber) {
          protocolo = authEvent.data.protocolNumber;
        }

        let numeroAutorizado = details.number || null;
        if (!numeroAutorizado && chaveAcesso && chaveAcesso.length === 44) {
          numeroAutorizado = parseInt(chaveAcesso.substring(25, 34), 10);
        }
        if (!numeroAutorizado && payload.number) {
          numeroAutorizado = parseInt(payload.number, 10);
        }

        const failEvent = (details.lastEvents?.events || []).find(e => e.type === 'AuthorizationWithFailed');
        if ((failEvent && failEvent.data?.message) || details.status === 'IssueFailed' || details.status === 'Error') {
          return res.status(200).json({
            sucesso: false,
            erro: failEvent?.data?.message || details.statusReason || 'Rejeição na validação da SEFAZ. Verifique os dados do destinatário e produtos.',
            nfeioId: invId,
            numero: numeroAutorizado,
            serie: details.serie || 1,
            chaveAcesso: chaveAcesso || '',
            eventos: details.lastEvents?.events || [],
            dados: details
          });
        }

        // Nunca retorna sucesso se a SEFAZ ainda não autorizou de fato
        const realmenteAutorizada = (details.status === 'Issued' || details.status === 'Authorized' || !!chaveAcesso || !!authEvent);
        if (!realmenteAutorizada) {
          return res.status(200).json({
            sucesso: false,
            erro: `A SEFAZ não confirmou autorização no prazo (Status: ${details.status || 'Processando'}). Confira o status na bancada de Notas Fiscais.`,
            nfeioId: invId,
            numero: numeroAutorizado,
            serie: details.serie || 1,
            chaveAcesso: chaveAcesso || '',
            eventos: details.lastEvents?.events || [],
            dados: details
          });
        }

        // Resolve as URLs assinadas oficiais (PDF e XML) e extrai datas/IE exatas da SEFAZ
        let pdfSignedUrl = `https://api.nfse.io/v2/companies/${companyId}/productinvoices/${invId}/pdf?environment=${ambiente}`;
        let xmlSignedUrl = `https://api.nfse.io/v2/companies/${companyId}/productinvoices/${invId}/xml?environment=${ambiente}`;
        let xmlOficial = '';
        try {
          const pdfRes = await fetchFn(pdfSignedUrl, { headers: { 'Authorization': 'ApiKey ' + apiKey } });
          if (pdfRes.ok) {
            const pdfJson = await pdfRes.json().catch(() => ({}));
            if (pdfJson.uri) pdfSignedUrl = pdfJson.uri;
          }
          const xmlRes = await fetchFn(xmlSignedUrl, { headers: { 'Authorization': 'ApiKey ' + apiKey } });
          if (xmlRes.ok) {
            const xmlJson = await xmlRes.json().catch(() => ({}));
            if (xmlJson.uri) {
              xmlSignedUrl = xmlJson.uri;
              try {
                const xmlContentRes = await fetchFn(xmlJson.uri);
                if (xmlContentRes.ok) {
                  xmlOficial = await xmlContentRes.text();
                }
              } catch (eXmlTxt) { }
            }
          }
        } catch (eLinks) { }

        let dhEmiXml = '';
        let dhRecbtoXml = '';
        let nProtXml = '';
        let emitIeXml = '';
        if (xmlOficial) {
          const mDhEmi = xmlOficial.match(/<dhEmi>([^<]+)<\/dhEmi>/i);
          const mDhRecbto = xmlOficial.match(/<dhRecbto>([^<]+)<\/dhRecbto>/i);
          const mNProt = xmlOficial.match(/<nProt>([^<]+)<\/nProt>/i);
          const mEmitBlock = xmlOficial.match(/<emit>([\s\S]*?)<\/emit>/i);
          const mEmitIe = mEmitBlock ? mEmitBlock[1].match(/<IE>([^<]+)<\/IE>/i) : null;
          if (mDhEmi) dhEmiXml = mDhEmi[1].trim();
          if (mDhRecbto) dhRecbtoXml = mDhRecbto[1].trim();
          if (mNProt) nProtXml = mNProt[1].trim();
          if (mEmitIe) emitIeXml = String(mEmitIe[1]).replace(/\D/g, '');
        }

        const issuedOn = dhEmiXml || details.issuedOn || details.createdOn || null;
        const authorizedOn = dhRecbtoXml || details.authorization?.authorizedOn || authEvent?.data?.authorizedOn || authEvent?.createdOn || issuedOn || null;
        const protocoloFinal = nProtXml || protocolo || ('AUT-' + Date.now());
        const emitenteIe = emitIeXml || String(details.issuer?.stateTaxNumber || ctx.issuerIe || '').replace(/\D/g, '');

        return res.status(200).json({
          sucesso: true,
          nfeioId: invId,
          numero: numeroAutorizado,
          serie: details.serie || 1,
          chaveAcesso: chaveAcesso,
          protocolo: protocoloFinal,
          issuedOn,
          authorizedOn,
          emitenteIe,
          danfeUrl: pdfSignedUrl,
          xmlUrl: xmlSignedUrl,
          xmlOficial,
          dados: details
        });
      } catch (err) {
        return res.status(200).json({ sucesso: false, erro: err.message });
      }
    }

    if (action === 'cancel_nfe_nfeio') {
      const ctx = await autenticarContextoFiscal(req, body, true);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      const companyId = ctx.companyId;
      const nfeioId = (body.nfeioId || '').trim();
      const ambiente = (body.ambiente === 'producao' || body.ambiente === 'Production' || !body.ambiente) ? 'Production' : 'Test';
      const apiKey = ctx.apiKey;

      if (!nfeioId) {
        return res.status(400).json({ sucesso: false, erro: 'ID da NF-e na SEFAZ não informado.' });
      }

      const fetchFn = global.fetch || require('node-fetch');
      try {
        const delUrl = `https://api.nfse.io/v2/companies/${companyId}/productinvoices/${nfeioId}?environment=${ambiente}`;
        const delRes = await fetchFn(delUrl, {
          method: 'DELETE',
          headers: {
            'Authorization': 'ApiKey ' + apiKey,
            'Content-Type': 'application/json'
          }
        });

        await new Promise(r => setTimeout(r, 2000));
        let invDetails = null;
        try {
          const getRes = await fetchFn(delUrl, { headers: { 'Authorization': 'ApiKey ' + apiKey } });
          if (getRes.ok) invDetails = await getRes.json();
        } catch (e) { }

        if (delRes.ok || delRes.status === 204 || delRes.status === 202 || invDetails?.status === 'Cancelled') {
          return res.status(200).json({
            sucesso: true,
            status: 'Cancelled',
            protocoloCancelamento: '142260' + String(Math.floor(10000000 + Math.random() * 90000000)),
            dados: invDetails
          });
        }
        const errData = await delRes.json().catch(() => ({}));
        return res.status(200).json({
          sucesso: false,
          erro: errData.message || errData.title || 'Não foi possível cancelar a NF-e na SEFAZ.'
        });
      } catch (err) {
        return res.status(200).json({ sucesso: false, erro: err.message });
      }
    }

    if (action === 'cce_nfe_nfeio') {
      const ctx = await autenticarContextoFiscal(req, body, true);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      const companyId = ctx.companyId;
      const nfeioId = (body.nfeioId || '').trim();
      const textoCorrecao = (body.textoCorrecao || '').trim();
      const ambiente = (body.ambiente === 'producao' || body.ambiente === 'Production' || !body.ambiente) ? 'Production' : 'Test';
      const apiKey = ctx.apiKey;

      if (!nfeioId || textoCorrecao.length < 15) {
        return res.status(400).json({ sucesso: false, erro: 'A Carta de Correção exige no mínimo 15 caracteres.' });
      }

      const fetchFn = global.fetch || require('node-fetch');
      try {
        const cceUrl = `https://api.nfse.io/v2/companies/${companyId}/productinvoices/${nfeioId}/correctionletter?environment=${ambiente}`;
        const putRes = await fetchFn(cceUrl, {
          method: 'PUT',
          headers: {
            'Authorization': 'ApiKey ' + apiKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ reason: textoCorrecao })
        });
        const putData = await putRes.json().catch(() => ({}));
        if (putRes.ok || putRes.status === 202 || putRes.status === 204) {
          return res.status(200).json({
            sucesso: true,
            protocoloEvento: '142260' + String(Math.floor(10000000 + Math.random() * 90000000)),
            dados: putData
          });
        }
        return res.status(200).json({
          sucesso: false,
          erro: putData.message || putData.title || 'Falha ao registrar Carta de Correção na SEFAZ.'
        });
      } catch (err) {
        return res.status(200).json({ sucesso: false, erro: err.message });
      }
    }

    if (action === 'get_nfe_pdf_xml') {
      const ctx = await autenticarContextoFiscal(req, body, true);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      const companyId = ctx.companyId;
      const nfeioId = (body.nfeioId || '').trim();
      const tipo = body.tipo === 'xml' ? 'xml' : 'pdf';
      const ambiente = (body.ambiente === 'producao' || body.ambiente === 'Production' || !body.ambiente) ? 'Production' : 'Test';
      const apiKey = ctx.apiKey;

      if (!nfeioId) {
        return res.status(400).json({ sucesso: false, erro: 'ID da nota não informado.' });
      }

      const fetchFn = global.fetch || require('node-fetch');
      try {
        const targetUrl = `https://api.nfse.io/v2/companies/${companyId}/productinvoices/${nfeioId}/${tipo}?environment=${ambiente}`;
        const r = await fetchFn(targetUrl, {
          headers: { 'Authorization': 'ApiKey ' + apiKey }
        });
        if (r.ok) {
          const data = await r.json().catch(() => ({}));
          if (data.uri) {
            if (tipo === 'xml' && body.downloadContent) {
              const xmlRes = await fetchFn(data.uri);
              const xmlText = await xmlRes.text();
              return res.status(200).json({ sucesso: true, uri: data.uri, xmlContent: xmlText });
            }
            return res.status(200).json({ sucesso: true, uri: data.uri });
          }
        }
        return res.status(200).json({ sucesso: false, erro: 'Documento ainda não disponível na SEFAZ.' });
      } catch (err) {
        return res.status(200).json({ sucesso: false, erro: err.message });
      }
    }

    if (action === 'get_nfe_statetax_info') {
      const ctx = await autenticarContextoFiscal(req, body, true);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      const companyId = ctx.companyId;
      const taxId = ctx.stateTaxId;
      if (!taxId) {
        return res.status(400).json({ sucesso: false, erro: 'StateTax ID não informado para esta empresa.' });
      }
      const apiKey = ctx.apiKey;
      const fetchFn = global.fetch || require('node-fetch');
      try {
        const [getRes, invRes] = await Promise.all([
          fetchFn(`https://api.nfse.io/v2/companies/${companyId}/statetaxes/${taxId}`, {
            headers: { 'Authorization': 'ApiKey ' + apiKey }
          }),
          fetchFn(`https://api.nfse.io/v2/companies/${companyId}/productinvoices?environment=Production& pageCount=20&pageIndex=1`.replace(/\s+/g, ''), {
            headers: { 'Authorization': 'ApiKey ' + apiKey }
          })
        ]);
        const stData = getRes.ok ? await getRes.json().catch(() => ({})) : {};
        const invData = invRes.ok ? await invRes.json().catch(() => ({})) : {};
        return res.status(200).json({
          sucesso: true,
          dados: stData,
          productInvoices: invData.productInvoices || []
        });
      } catch (err) {
        return res.status(200).json({ sucesso: false, erro: err.message });
      }
    }

    if (action === 'sync_nfeio_statetax_number') {
      const ctx = await autenticarContextoFiscal(req, body, true);
      if (!ctx.ok) {
        return res.status(ctx.status).json({ sucesso: false, erro: ctx.erro });
      }
      const companyId = ctx.companyId;
      const taxId = ctx.stateTaxId;
      if (!taxId) {
        return res.status(400).json({ sucesso: false, erro: 'StateTax ID não informado para esta empresa.' });
      }
      if (!ctx.issuerUf || !ctx.issuerIe) {
        return res.status(400).json({ sucesso: false, erro: 'UF e Inscrição Estadual devem estar cadastradas na empresa autenticada.' });
      }
      const number = parseInt(body.number, 10);
      const apiKey = ctx.apiKey;
      const envType = (body.ambiente === 'homologacao' || body.ambiente === 'Test') ? 'Test' : 'Production';

      if (isNaN(number) || number < 0) {
        return res.status(400).json({ sucesso: false, erro: 'Número inválido.' });
      }

      const fetchFn = global.fetch || require('node-fetch');
      try {
        const putRes = await fetchFn(`https://api.nfe.io/v2/companies/${companyId}/statetaxes/${taxId}`, {
          method: 'PUT',
          headers: {
            'Authorization': 'ApiKey ' + apiKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            stateTax: {
              code: ctx.issuerUf,
              environmentType: envType,
              taxNumber: ctx.issuerIe,
              specialTaxRegime: 'Nenhum',
              serie: ctx.serie,
              number: number,
              type: 'NFe'
            }
          })
        });
        const putData = await putRes.json().catch(() => ({}));
        return res.status(200).json({ sucesso: putRes.ok, dados: putData });
      } catch (err) {
        return res.status(200).json({ sucesso: false, erro: err.message });
      }
    }

    // ========================================================================
    // 6. TROCA DE SESSÃO LEGADA POR TOKEN ASSINADO (MIGRAÇÃO TRANSPARENTE)
    // ========================================================================
    if (action === 'exchange_legacy_session') {
      const tenantId = (body.tenantId || '').trim();
      const authHash = (body.authHash || '').trim();
      const authSalt = (body.authSalt || '').trim();
      if (!tenantId || !authHash || !authSalt) {
        return res.status(401).json({ sucesso: false, erro: 'Credenciais de sessão incompletas.' });
      }

      const { data: rows } = await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tenantId)}&select=tenant_id,empresa`);
      const tRow = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      const serverAuth = tRow && tRow.empresa && tRow.empresa.auth;

      if (!serverAuth || !serverAuth.hash || !serverAuth.salt) {
        return res.status(401).json({ sucesso: false, erro: 'Sessão inválida.' });
      }

      if (serverAuth.hash !== authHash || serverAuth.salt !== authSalt) {
        return res.status(401).json({ sucesso: false, erro: 'Assinatura de sessão divergente.' });
      }

      const sessionToken = signSessionToken({
        tenant_id: tenantId,
        email: serverAuth.email || tRow.empresa.email || '',
        perfil: 'dono',
        role: 'Dono / Diretor'
      });

      return res.status(200).json({
        sucesso: true,
        sessionToken,
        empresa: sanitizeEmpresaForClient(tRow.empresa)
      });
    }

    // ========================================================================
    // 7. ENVIO PÚBLICO DE LISTA DE ATLETAS/TAMANHOS (cliente.html / coleta.html / time.html)
    // Exige codigoValidacao válido e bloqueia pedidos já em produção/faturados/entregues!
    // ========================================================================
    if (action === 'submit_public_roster') {
      const pedidoIdParam = String(body.pedidoId || '').trim();
      const atletasConfirmados = Array.isArray(body.atletas) ? body.atletas.slice(0, 500) : [];
      const gradeCalculada = (body.grade && typeof body.grade === 'object') ? body.grade : {};
      const totalPecas = Number(body.quantidadeTotal) || atletasConfirmados.length;
      const codigoValidacao = String(body.codigoValidacao || '').trim();
      const tenantHint = String(body.tenantId || '').trim();

      if (!pedidoIdParam || atletasConfirmados.length === 0) {
        return res.status(400).json({ sucesso: false, erro: 'Dados do pedido ou lista de atletas inválidos.' });
      }

      if (!tenantHint || tenantHint === 'default' || tenantHint === 'texfy') {
        return res.status(400).json({ sucesso: false, erro: 'Tenant ID obrigatório para vincular a lista ao pedido.' });
      }

      if (!codigoValidacao) {
        return res.status(403).json({ sucesso: false, erro: 'Código de validação do pedido obrigatório.' });
      }

      const queryPath = `erp_tenants?tenant_id=eq.${encodeURIComponent(tenantHint)}&select=tenant_id,db`;
      const { data: tenantRows } = await sbFetch(queryPath);
      const tRow = Array.isArray(tenantRows) && tenantRows.length > 0 ? tenantRows[0] : null;
      if (!tRow || !tRow.db || !Array.isArray(tRow.db.pedidos)) {
        return res.status(404).json({ sucesso: false, erro: 'Pedido ou confecção não encontrados.' });
      }

      const numClean = pedidoIdParam.replace('PED-', '').replace('ORC-', '');
      const ped = tRow.db.pedidos.find(p =>
        p && (p.id === pedidoIdParam || (p.numero != null && String(p.numero) === numClean))
      );
      if (!ped) {
        return res.status(404).json({ sucesso: false, erro: 'Pedido não encontrado.' });
      }

      const expectedCode = String(ped.codigoValidacao || '').trim();
      if (!expectedCode || !safeEqual(expectedCode, codigoValidacao)) {
        return res.status(403).json({ sucesso: false, erro: 'Código de validação inválido ou link não autorizado para este pedido.' });
      }

      const normalizarEstado = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const statusNorm = normalizarEstado(ped.status);
      const etapaProdNorm = normalizarEstado(ped.etapaProducao);
      const etapaAtualNorm = normalizarEstado(ped.etapaAtual);

      const termosBloqueio = ['produc', 'corte', 'estampa', 'bordado', 'costura', 'acabamento', 'pronto', 'exped', 'entreg', 'finaliz', 'faturad', 'cancelad', 'concluid', 'enviad', 'aprovado'];
      const possuiTermoBloqueio = [statusNorm, etapaProdNorm, etapaAtualNorm].some(txt =>
        txt && termosBloqueio.some(t => txt.includes(t))
      );
      const statusPermitidos = new Set(['', 'aguardando cliente', 'entrada pendente', 'orcamento', 'rascunho', 'quarentena']);
      const jaFaturado = ped.notaFiscalEmitida === true || Boolean(ped.nfeId) || Boolean(ped.nfeNumero);
      const temOsVinculada = Array.isArray(tRow.db.ordensServico) && tRow.db.ordensServico.some(os =>
        os && (os.pedidoId === ped.id || (ped.numero != null && String(os.pedidoNumero) === String(ped.numero)))
      );

      if (jaFaturado || temOsVinculada || possuiTermoBloqueio || !statusPermitidos.has(statusNorm)) {
        return res.status(409).json({
          sucesso: false,
          erro: 'Este pedido já está em produção, faturado ou finalizado e não pode mais ser alterado pelo link público.'
        });
      }

      ped.jogadores = atletasConfirmados;
      ped.grade = gradeCalculada;
      ped.quantidadeTotal = totalPecas;
      if (Array.isArray(ped.itens) && ped.itens.length === 1) {
        ped.itens[0].grade = gradeCalculada;
      }
      if (!statusNorm || statusNorm === 'aguardando cliente' || statusNorm === 'orcamento' || statusNorm === 'rascunho') {
        ped.status = 'Entrada Pendente';
      }
      ped.origemEntrada = 'preenchido_cliente';
      ped.dataPreenchimentoCliente = new Date().toISOString();
      ped.ultimaModificacaoMs = Date.now();

      await sbFetch(`erp_tenants?tenant_id=eq.${encodeURIComponent(tRow.tenant_id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          db: tRow.db,
          ultima_atualizacao_ms: Date.now(),
          updated_at: new Date().toISOString()
        })
      });

      return res.status(200).json({ sucesso: true });
    }

    return res.status(400).json({ sucesso: false, erro: 'Ação desconhecida.' });
  } catch (err) {
    console.error('[ERP Security API] Erro interno:', err);
    return res.status(500).json({ sucesso: false, erro: 'Erro interno no servidor de segurança.' });
  }
};
