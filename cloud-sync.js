/**
 * TEXFY ERP TÊXTIL - MOTOR DE NUVEM, BACKUP & IDENTIDADE EMPRESARIAL
 * Gerenciamento de Multi-tenant (Empresas), Sincronização e Backup Seguro
 */

(function() {
  'use strict';

  const STORAGE_KEY_EMPRESA = 'TEXFY_ERP_EMPRESA_CONFIG';
  const STORAGE_KEY_PERFIL = 'TEXFY_ERP_PERFIL_ATIVO';

  function isModoDemo() {
    return (window.TEXFY_IS_DEMO === true) ||
           (window.TEXPRO_IS_DEMO === true) || 
           (window.location && window.location.search && window.location.search.includes('demo=1')) || 
           (window.location && window.location.pathname && (window.location.pathname.includes('/demo') || window.location.pathname.includes('demo.html')));
  }

  function isSandboxIaAtivo() {
    return typeof window !== 'undefined' &&
           window.location &&
           window.location.hostname === 'localhost' &&
           window.location.port === '8081';
  }

  // Configuração Padrão Inicial Genérica (Sem dados de nenhum cliente real)
  const EMPRESA_PADRAO = {
    razaoSocial: "Texfy Confecções e Uniformes Industriais Ltda",
    nomeFantasia: "Texfy Indústria Têxtil",
    cnpj: "34.582.910/0001-44",
    inscricaoEstadual: "ISENTO",
    telefone: "(19) 99999-0000",
    email: "contato@texfy.com.br",
    chavePix: "contato@texfy.com.br",
    tipoChavePix: "Email",
    endereco: "Av. Industrial Têxtil, 1000",
    complemento: "Galpão 2",
    bairro: "Distrito Industrial",
    cidade: "Americana",
    uf: "SP",
    cep: "13470-000",
    logoUrl: "assets/texfy-logo.svg?v=10.0.0",
    rodapeProposta: "Proposta válida por 15 dias corridos.",
    rodapeFicha: "Ordem de Produção. Conferir grade e aviamentos antes do corte."
  };

  // Perfis de Acesso e Permissões
  const PERFIS_PERMISSOES = {
    dono: {
      id: "dono",
      nome: "Diretoria / Dono",
      cargo: "👑 Dono / Gerente Geral",
      avatar: "ADM",
      podeVerFinanceiro: true,
      podeVerDRE: true,
      podeVerCustosMargem: true,
      podeVerConfiguracoes: true,
      abasPermitidas: ["abertura", "pedidos", "os", "nesting", "faccoes", "estoque", "produtos", "financeiro", "dre", "compras", "clientes", "quarentena", "equipe", "envios", "nfe", "gestao", "empresa"]
    },
    vendedor: {
      id: "vendedor",
      nome: "Vendedor / Comercial",
      cargo: "💼 Vendedor / Atendimento",
      avatar: "VND",
      podeVerFinanceiro: false,
      podeVerDRE: false,
      podeVerCustosMargem: false,
      podeVerConfiguracoes: false,
      abasPermitidas: ["abertura", "pedidos", "produtos", "estoque", "clientes", "quarentena"]
    },
    oficina: {
      id: "oficina",
      nome: "Encarregado de Corte & Costura",
      cargo: "✂️ Oficina / Chão de Fábrica",
      avatar: "OFC",
      podeVerFinanceiro: false,
      podeVerDRE: false,
      podeVerCustosMargem: false,
      podeVerConfiguracoes: false,
      abasPermitidas: ["pedidos", "os", "nesting", "faccoes", "estoque", "quarentena", "envios"]
    }
  };

  function obterEmpresaConfig() {
    if (isModoDemo()) {
      return Object.assign({}, EMPRESA_PADRAO, {
        razaoSocial: "Texfy Confecções e Uniformes Industriais Ltda",
        nomeFantasia: "Texfy Indústria Têxtil",
        cnpj: "34.582.910/0001-44",
        telefone: "11987654321",
        email: "contato@texfy.com.br",
        cidade: "Americana",
        uf: "SP",
        logoUrl: "assets/texfy-logo.svg?v=10.0.0"
      });
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY_EMPRESA) || localStorage.getItem('TEXPRO_ERP_EMPRESA_CONFIG');
      if (raw) {
        return Object.assign({}, EMPRESA_PADRAO, JSON.parse(raw));
      }
    } catch (e) {
      console.warn('Erro ao carregar dados da empresa:', e);
    }
    return Object.assign({}, EMPRESA_PADRAO);
  }

  function salvarEmpresaConfig(dados) {
    if (isModoDemo()) {
      const atual = obterEmpresaConfig();
      const novo = Object.assign({}, atual, dados);
      atualizarElementosVisuaisEmpresa(novo);
      return novo;
    }
    try {
      const atual = obterEmpresaConfig();
      const novo = Object.assign({}, atual, dados);
      localStorage.setItem(STORAGE_KEY_EMPRESA, JSON.stringify(novo));
      if (window.ERP && typeof window.ERP.obterDb === 'function') {
        const localDb = window.ERP.obterDb();
        if (localDb) localDb.empresa = Object.assign({}, localDb.empresa || {}, novo);
      }
      atualizarElementosVisuaisEmpresa(novo);
      return novo;
    } catch (e) {
      console.error('Erro ao salvar dados da empresa:', e);
      return null;
    }
  }

  function decodificarPayloadTokenAssinado(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    try {
      const base64Url = token.split('.')[0];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonStr = decodeURIComponent(atob(base64).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
      return JSON.parse(jsonStr);
    } catch (e) {
      return null;
    }
  }

  function obterTokenSessao() {
    try {
      return sessionStorage.getItem('TEXFY_ERP_SESSION_TOKEN') || localStorage.getItem('TEXFY_ERP_SESSION_TOKEN') || null;
    } catch (e) {
      return null;
    }
  }

  function salvarTokenSessao(token) {
    try {
      if (token) {
        sessionStorage.setItem('TEXFY_ERP_SESSION_TOKEN', token);
        localStorage.setItem('TEXFY_ERP_SESSION_TOKEN', token);
        // Mantém o sessionToken sincronizado dentro dos objetos de sessão persistente
        ['TEXFY_ERP_AUTH_USER', 'TEXFY_ERP_PERSISTENT_SESSION'].forEach((k) => {
          try {
            const rawSess = (k === 'TEXFY_ERP_AUTH_USER' ? sessionStorage.getItem(k) : localStorage.getItem(k));
            if (rawSess) {
              const parsed = JSON.parse(rawSess);
              if (parsed && typeof parsed === 'object') {
                parsed.sessionToken = token;
                parsed.salvoEm = Date.now();
                const serialized = JSON.stringify(parsed);
                sessionStorage.setItem('TEXFY_ERP_AUTH_USER', serialized);
                localStorage.setItem('TEXFY_ERP_PERSISTENT_SESSION', serialized);
              }
            }
          } catch (eSyncTok) {}
        });
      } else {
        sessionStorage.removeItem('TEXFY_ERP_SESSION_TOKEN');
        localStorage.removeItem('TEXFY_ERP_SESSION_TOKEN');
      }
    } catch (e) {}
  }

  async function garantirTokenSessao() {
    const tokExistente = obterTokenSessao();
    if (tokExistente) return tokExistente;
    try {
      const tenantId = obterTenantId();
      if (!tenantId) return null;
      const emp = obterEmpresaConfig();
      const authObj = tenantAuthAtivo || (emp && emp.auth) || null;
      if (authObj && authObj.hash && authObj.salt) {
        const resp = await fetch('/api/erp-security', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'exchange_legacy_session',
            tenantId,
            authHash: authObj.hash,
            authSalt: authObj.salt
          })
        });
        if (resp && resp.ok) {
          const resData = await resp.json();
          if (resData && resData.sucesso && resData.sessionToken) {
            salvarTokenSessao(resData.sessionToken);
            if (resData.empresa) salvarEmpresaConfig(resData.empresa);
            return resData.sessionToken;
          }
        }
      }
    } catch (e) {}
    return null;
  }

  function obterPerfilAtivo() {
    try {
      // Blindagem anti-F12: sempre prioriza o cargo assinado no token criptográfico do servidor
      const tokenPayload = decodificarPayloadTokenAssinado(obterTokenSessao());
      if (tokenPayload && tokenPayload.perfil && PERFIS_PERMISSOES[tokenPayload.perfil]) {
        if (tokenPayload.perfil !== 'dono') {
          return PERFIS_PERMISSOES[tokenPayload.perfil];
        }
      }
      const user = obterUsuarioLogado();
      if (user && user.user_metadata && user.user_metadata.perfil) {
        const pId = user.user_metadata.perfil;
        if (pId !== 'dono') {
          return PERFIS_PERMISSOES[pId] || PERFIS_PERMISSOES.oficina;
        }
        return PERFIS_PERMISSOES[pId] || PERFIS_PERMISSOES.dono;
      }
      if (isModoDemo()) {
        const perfilId = localStorage.getItem(STORAGE_KEY_PERFIL) || 'dono';
        return PERFIS_PERMISSOES[perfilId] || PERFIS_PERMISSOES.dono;
      }
      return PERFIS_PERMISSOES.dono;
    } catch (e) {
      return PERFIS_PERMISSOES.dono;
    }
  }

  function definirPerfilAtivo(perfilId) {
    const tokenPayload = decodificarPayloadTokenAssinado(obterTokenSessao());
    const user = obterUsuarioLogado();
    // Bloqueio rigoroso: se o token assinado ou o usuário logado não for 'dono', impede elevação de privilégio via F12
    if (tokenPayload && tokenPayload.perfil && tokenPayload.perfil !== 'dono') {
      perfilId = tokenPayload.perfil;
    } else if (user && user.user_metadata && user.user_metadata.perfil && user.user_metadata.perfil !== 'dono') {
      perfilId = user.user_metadata.perfil;
    }
    const p = PERFIS_PERMISSOES[perfilId] || PERFIS_PERMISSOES.dono;
    try {
      localStorage.setItem(STORAGE_KEY_PERFIL, p.id);
    } catch (e) {}
    atualizarVisuaisPerfil(p);
    return p;
  }

  function atualizarVisuaisPerfil(perfil) {
    // Atualiza o badge oficial na barra superior (navbar)
    const roleBadgeText = document.getElementById('navbarUserRoleText');
    if (roleBadgeText) {
      roleBadgeText.textContent = perfil.cargo || perfil.nome;
    }

    const sel = document.getElementById('selectPerfilUsuario');
    if (sel) {
      if (sel.value !== perfil.id) sel.value = perfil.id;
      const tokenPayload = decodificarPayloadTokenAssinado(obterTokenSessao());
      if (!isModoDemo() && tokenPayload && tokenPayload.perfil && tokenPayload.perfil !== 'dono') {
        sel.disabled = true;
        sel.style.pointerEvents = 'none';
        sel.style.opacity = '0.75';
      }
    }

    const user = obterUsuarioLogado();
    const nomeExibicao = (user && user.user_metadata && (user.user_metadata.full_name || user.user_metadata.company_name)) || perfil.nome;

    const av = document.getElementById('sidebarUserAvatar');
    if (av) {
      const iniciais = (nomeExibicao.replace(/[^a-zA-Z]/g, '').substring(0, 2) || perfil.avatar || 'US').toUpperCase();
      av.textContent = iniciais;
    }

    const un = document.getElementById('sidebarUserName');
    if (un) un.textContent = nomeExibicao;

    const ur = document.getElementById('sidebarUserRole');
    if (ur) ur.textContent = perfil.cargo;

    // Controla visibilidade dos itens do menu lateral conforme as permissões do perfil
    document.querySelectorAll('.sidebar-menu .menu-item').forEach(item => {
      const aba = item.getAttribute('data-aba');
      if (aba) {
        if (perfil.abasPermitidas.includes(aba)) {
          item.style.display = 'flex';
        } else {
          item.style.display = 'none';
        }
      }
    });
  }

  function atualizarElementosVisuaisEmpresa(empresa) {
    if (empresa) {
      if (empresa.nomeFantasia && /bravvi/i.test(empresa.nomeFantasia)) {
        empresa.nomeFantasia = 'Texfy Indústria Têxtil';
      }
      if (empresa.razaoSocial && /bravvi/i.test(empresa.razaoSocial)) {
        empresa.razaoSocial = 'Texfy Confecções e Uniformes Industriais Ltda';
      }
    }
    // Header da sidebar (Marca Oficial do Sistema ou Marca Própria Customizada)
    const title = document.getElementById('sidebarBrandTitle');
    if (title) {
      if (empresa.nomeFantasia && !empresa.nomeFantasia.toLowerCase().includes('texfy')) {
        title.textContent = empresa.nomeFantasia.toUpperCase();
      } else {
        title.textContent = 'TEXFY';
      }
    }

    const sub = document.getElementById('sidebarBrandSubtitle');
    if (sub) sub.textContent = 'ERP TÊXTIL';

    const icon = document.getElementById('sidebarBrandIcon');
    if (icon) {
      if (empresa.logoUrl && empresa.logoUrl.startsWith('data:image')) {
        icon.innerHTML = `<img src="${empresa.logoUrl}" style="width: 100%; height: 100%; object-fit: contain; border-radius: 4px;" alt="Logo">`;
        icon.style.background = 'transparent';
        icon.style.padding = '0';
      } else if (!empresa.nomeFantasia || empresa.nomeFantasia.toLowerCase().includes('texfy')) {
        icon.innerHTML = `<img src="assets/texfy-icon.svg?v=10.0.0" style="width: 100%; height: 100%; object-fit: contain; border-radius: 4px;" alt="Texfy">`;
        icon.style.background = 'transparent';
        icon.style.padding = '0';
      } else {
        const sigla = empresa.nomeFantasia.substring(0, 2).toUpperCase();
        icon.textContent = sigla;
      }
    }

    // Top navbar (Identificação da Fábrica/Empresa operando no momento)
    const headerNome = document.getElementById('headerEmpresaNome');
    if (headerNome) headerNome.textContent = empresa.nomeFantasia || empresa.razaoSocial || 'Texfy Indústria Têxtil';

    const headerCnpj = document.getElementById('headerEmpresaCnpj');
    if (headerCnpj) headerCnpj.textContent = `CNPJ: ${empresa.cnpj || 'Não Informado'}`;

    // Verifica a assinatura e status de pagamento da confecção
    verificarStatusAssinaturaEmpresa(empresa);
  }

  // ==========================================================================
  // ESCUDO DE INADIMPLÊNCIA & GESTÃO DE ASSINATURAS (CAKTO)
  // ==========================================================================
  const LINK_PAGAMENTO_ASSINATURA = 'https://pay.cakto.com.br/rb6atzs_1178556';

  function verificarStatusAssinaturaEmpresa(empresa) {
    if (isModoDemo()) return; // Modo demonstração não possui bloqueio

    const dadosEmp = empresa || obterEmpresaConfig();

    // Bloqueio manual imediato do painel diretor
    if (dadosEmp && (dadosEmp.statusAssinatura === 'bloqueada' || dadosEmp.statusAssinatura === 'suspensa' || dadosEmp.statusAssinatura === 'cancelada' || dadosEmp.bloqueadoManual === true)) {
      exibirModalBloqueioInadimplencia(dadosEmp, 999);
      return;
    }
    const vencimentoStr = dadosEmp.dataVencimento || 
                          localStorage.getItem('TEXFY_ERP_ASSINATURA_VENCIMENTO') || 
                          dadosEmp.vencimento;

    if (!vencimentoStr) return;

    const agora = new Date();
    const dataVenc = new Date(vencimentoStr);
    if (isNaN(dataVenc.getTime())) return;

    const diffMs = agora.getTime() - dataVenc.getTime();
    const diasAtraso = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    // Se está em dia (vencimento no futuro)
    if (diasAtraso < 0) {
      removerAvisosAssinatura();
      return;
    }

    // Se está nos 3 primeiros dias de atraso: Carência Amigável (Não trava o chão de fábrica)
    if (diasAtraso <= 3) {
      exibirBannerCarencia(dataVenc, 3 - diasAtraso);
      return;
    }

    // Mais de 3 dias de atraso: BLOQUEIO TOTAL OPERACIONAL (PAYWALL)
    exibirModalBloqueioInadimplencia(dadosEmp, diasAtraso);
  }

  function removerAvisosAssinatura() {
    const banner = document.getElementById('texfyBannerCarencia');
    if (banner) banner.remove();
    const modal = document.getElementById('texfyModalPaywall');
    if (modal) modal.remove();
  }

  function exibirBannerCarencia(dataVenc, diasRestantes) {
    if (document.getElementById('texfyBannerCarencia')) return;
    const banner = document.createElement('div');
    banner.id = 'texfyBannerCarencia';
    banner.style.cssText = `
      background: #fef3c7;
      color: #92400e;
      border-bottom: 2px solid #f59e0b;
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 700;
      display: flex;
      justify-content: space-between;
      align-items: center;
      position: sticky;
      top: 0;
      z-index: 99999;
      font-family: 'Plus Jakarta Sans', sans-serif;
    `;
    banner.innerHTML = `
      <div style="display: flex; align-items: center; gap: 8px;">
        <span>⚠️</span>
        <span>Atenção: A mensalidade da sua fábrica venceu em ${dataVenc.toLocaleDateString('pt-BR')}. Você tem <strong>${diasRestantes} dia(s) de tolerância</strong> antes do bloqueio das fichas técnicas.</span>
      </div>
      <a href="${LINK_PAGAMENTO_ASSINATURA}" target="_blank" style="background: #0d9488; color: #ffffff; padding: 5px 14px; border-radius: 9999px; text-decoration: none; font-size: 12px; font-weight: 800;">
        Regularizar Mensalidade &rarr;
      </a>
    `;
    document.body.prepend(banner);
  }

  function exibirModalBloqueioInadimplencia(empresa, diasAtraso) {
    if (document.getElementById('texfyModalPaywall')) return;

    // Desativa rolagem do fundo
    document.body.style.overflow = 'hidden';

    const overlay = document.createElement('div');
    overlay.id = 'texfyModalPaywall';
    overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      background: rgba(3, 43, 53, 0.96);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      z-index: 9999999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: 'Plus Jakarta Sans', sans-serif;
      color: #ffffff;
    `;

    overlay.innerHTML = `
      <div style="background: #ffffff; color: #0f172a; border-radius: 20px; max-width: 520px; width: 100%; padding: 40px 32px; text-align: center; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.4); border: 2px solid #cbd5e1;">
        <img src="assets/texfy-logo.svg?v=10.0.0" style="height: 48px; width: auto; object-fit: contain; margin-bottom: 20px;" alt="Texfy ERP">
        
        <div style="display: inline-flex; align-items: center; gap: 6px; background: #fee2e2; color: #dc2626; border: 1px solid #fca5a5; padding: 4px 12px; border-radius: 9999px; font-size: 11.5px; font-weight: 800; letter-spacing: 0.5px; margin-bottom: 16px;">
          ACESSO OPERACIONAL SUSPENSO
        </div>

        <h2 style="font-family: 'Outfit', sans-serif; font-size: 24px; font-weight: 800; color: #032b35; margin-bottom: 10px;">
          Mensalidade Pendente
        </h2>

        <p style="font-size: 14px; color: #475569; line-height: 1.55; margin-bottom: 24px;">
          A assinatura da confecção <strong>${empresa.nomeFantasia || empresa.razaoSocial || 'sua confecção'}</strong> venceu há <strong>${diasAtraso} dias</strong>.<br><br>
          Seus dados, pedidos e fichas técnicas continuam <strong>100% salvos e protegidos</strong>. Para retomar a emissão de orçamentos e a produção no chão de fábrica, efetue o pagamento da mensalidade.
        </p>

        <div style="display: flex; flex-direction: column; gap: 12px;">
          <a href="${LINK_PAGAMENTO_ASSINATURA}" target="_blank" style="background: #0d9488; color: #ffffff; padding: 14px 20px; border-radius: 9999px; text-decoration: none; font-weight: 800; font-size: 15px; box-shadow: 0 4px 14px rgba(13, 148, 136, 0.4); display: flex; align-items: center; justify-content: center; gap: 8px;">
            💳 Pagar Mensalidade via Cartão ou Pix (Desbloqueio Automático) &rarr;
          </a>

          <a href="https://wa.me/554499856245?text=Ol%C3%A1!%20Minha%20mensalidade%20do%20Texfy%20ERP%20venceu%20e%20quero%20enviar%20o%20comprovante%20para%20desbloqueio." target="_blank" style="background: #f1f5f9; color: #334155; padding: 12px 20px; border-radius: 9999px; text-decoration: none; font-weight: 700; font-size: 13.5px; border: 1px solid #cbd5e1; display: flex; align-items: center; justify-content: center; gap: 8px;">
            💬 Enviar Comprovante de Pagamento no WhatsApp
          </a>

          <button onclick="window.location.reload()" style="background: transparent; border: none; color: #64748b; font-size: 12.5px; font-weight: 600; cursor: pointer; padding: 8px; text-decoration: underline;">
            🔄 Já efetuei o pagamento, verificar desbloqueio agora
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
  }

  // Backup & Restauração Completa do Banco
  function exportarBackupJson(dbAtual) {
    const dadosCompletos = {
      versao: "8.4.0",
      dataExportacao: new Date().toISOString(),
      empresa: obterEmpresaConfig(),
      padroesCustos: JSON.parse(localStorage.getItem('UNIFORMES_ERP_PADROES_CUSTOS') || '{}'),
      banco: dbAtual
    };

    const str = JSON.stringify(dadosCompletos, null, 2);
    const blob = new Blob([str], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dataFormatada = new Date().toISOString().split('T')[0];
    a.href = url;
    a.download = `backup_confeccao_erp_${dataFormatada}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function restaurarBackupJson(conteudoJson, callbackSucesso) {
    try {
      const obj = JSON.parse(conteudoJson);
      if (!obj.banco || !obj.banco.pedidos) {
        throw new Error('Arquivo de backup inválido ou incompatível.');
      }
      if (obj.empresa) {
        salvarEmpresaConfig(obj.empresa);
      }
      if (obj.padroesCustos) {
        localStorage.setItem('UNIFORMES_ERP_PADROES_CUSTOS', JSON.stringify(obj.padroesCustos));
      }
      if (typeof callbackSucesso === 'function') {
        callbackSucesso(obj.banco);
      }
      return true;
    } catch (err) {
      console.error('Erro na restauração:', err);
      alert('Erro ao restaurar arquivo de backup: ' + err.message);
      return false;
    }
  }

  // ==========================================================================
  // ==========================================================================
  // MOTOR DE CONEXÃO SUPABASE (POSTGRESQL REALTIME) & FIREBASE
  // ==========================================================================
  const STORAGE_KEY_SUPABASE = 'TEXFY_ERP_SUPABASE_CONFIG';
  const STORAGE_KEY_FIREBASE = 'TEXFY_ERP_FIREBASE_CONFIG';
  const STORAGE_KEY_PROVEDOR = 'TEXFY_ERP_CLOUD_PROVEDOR_ATIVO';

  let supabaseClient = null;
  let supabaseChannel = null;
  let firestoreDb = null;
  let unsubscribeRealtimeFirebase = null;
  let syncDebounceTimer = null;
  let syncEmVoo = 0;
  let ultimaAtualizacaoRemota = 0;
  let gatewayApiIndisponivelLocal = false;

  if (typeof window !== 'undefined' && !window.__texfySyncBeforeUnloadRegistrado) {
    window.__texfySyncBeforeUnloadRegistrado = true;
    window.addEventListener('beforeunload', (e) => {
      if (syncEmVoo > 0 || syncDebounceTimer !== null) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  const LIMITE_PAYLOAD_VERCEL_BYTES = Math.floor(4.2 * 1024 * 1024);
  const ALERTA_PAYLOAD_BYTES = Math.floor(3.2 * 1024 * 1024);
  let estadoSyncNuvem = { status: 'ok', codigoHttp: 200, mensagem: '', timestamp: 0, payloadBytes: 0 };
  let pollVersionInterval = null;
  let realtimeCallbackRegistrado = null;
  let checkVersionEmAndamento = false;
  let ultimoCheckVersionMs = 0;
  let listenersVisibilidadeRegistrados = false;
  let ultimoDbPendente = null;

  function obterChaveSyncPendente(tenantId) {
    return tenantId ? ('TEXFY_SYNC_PENDENTE_' + tenantId) : null;
  }

  function marcarSyncPendente(tenantId, pendente) {
    try {
      const k = obterChaveSyncPendente(tenantId);
      if (!k) return;
      if (pendente) {
        localStorage.setItem(k, String(Date.now()));
      } else {
        localStorage.removeItem(k);
      }
    } catch (e) {}
  }

  function temSyncPendente(tenantId) {
    try {
      const t = tenantId || obterTenantId();
      const k = obterChaveSyncPendente(t);
      return Boolean(k && localStorage.getItem(k));
    } catch (e) {
      return false;
    }
  }

  function calcularTamanhoBytesUtf8(str) {
    try {
      if (typeof Blob !== 'undefined') return new Blob([str]).size;
    } catch (e) {}
    return String(str || '').length;
  }

  function isAmbienteLocalhost() {
    return typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
       window.location.hostname === '127.0.0.1' ||
       window.location.protocol === 'file:');
  }

  function registrarBloqueioLocalSemApi(contexto) {
    gatewayApiIndisponivelLocal = true;
    console.warn(`[ISOLAMENTO LOCAL] ${contexto}: /api/erp-security indisponível (404/offline) em localhost/127.0.0.1. Gravação e fallback direto para a nuvem foram BLOQUEADOS para proteger a produção.`);
    definirTextoStatusNuvem('Modo Local (Isolado)', '#f8fafc', '#475569');
  }

  // Script SQL Oficial para o Banco de Dados Supabase
  const SQL_SCHEMA_SUPABASE = `-- ==============================================================
-- TEXFY ERP TÊXTIL - SCHEMA DO SUPABASE (POSTGRESQL REALTIME)
-- Cole e execute este script no "SQL Editor" do seu Supabase
-- ==============================================================

-- 1. Cria a tabela principal de multi-tenants e estado operacional
create table if not exists public.erp_tenants (
  tenant_id text primary key,
  db jsonb not null,
  empresa jsonb,
  ultima_atualizacao_ms bigint,
  versao_erp text default '8.4.0',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 2. Habilita o canal de Realtime (WebSockets) para a tabela
alter publication supabase_realtime add table public.erp_tenants;

-- 3. Habilita Row Level Security (RLS)
alter table public.erp_tenants enable row level security;

-- 4. Cria política de acesso público para o ERP
create policy "Acesso livre anonimo ao ERP"
on public.erp_tenants
for all
using (true)
with check (true);

-- 5. Tabela de atalhos personalizados de Detalhes de Confecção por empresa (multi-tenant)
create table if not exists public.erp_atalhos_confeccao (
  id uuid default gen_random_uuid() primary key,
  empresa_id text not null,
  nome text not null,
  texto text not null,
  criado_em timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_erp_atalhos_confeccao_empresa_id
  on public.erp_atalhos_confeccao (empresa_id);

alter table public.erp_atalhos_confeccao enable row level security;

drop policy if exists "Acesso seguro atalhos confeccao" on public.erp_atalhos_confeccao;

create policy "Acesso seguro atalhos confeccao"
  on public.erp_atalhos_confeccao
  for all
  using (empresa_id is not null and empresa_id <> '')
  with check (empresa_id is not null and empresa_id <> '');
`;

  function obterSqlCriacaoTabelasSupabase() {
    return SQL_SCHEMA_SUPABASE;
  }

  // --- SUPABASE CONFIG (NUNCA HARDCODAR CREDENCIAIS DE PRODUÇÃO NO FRONT-END) ---
  const SUPABASE_CONFIG_PADRAO = {
    url: "",
    anonKey: ""
  };

  function obterSupabaseConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SUPABASE) || localStorage.getItem('TEXPRO_ERP_SUPABASE_CONFIG');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.url && parsed.anonKey) {
          parsed.url = parsed.url.replace(/\/rest\/v1\/?$/, '').trim();
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar credenciais do Supabase:', e);
    }
    if (window.TEXFY_SUPABASE_CONFIG || window.TEXPRO_SUPABASE_CONFIG) {
      return window.TEXFY_SUPABASE_CONFIG || window.TEXPRO_SUPABASE_CONFIG;
    }
    return Object.assign({}, SUPABASE_CONFIG_PADRAO);
  }

  function salvarSupabaseConfig(config) {
    try {
      if (!config) {
        localStorage.removeItem(STORAGE_KEY_SUPABASE);
        supabaseClient = null;
        if (supabaseChannel) {
          supabaseChannel.unsubscribe();
          supabaseChannel = null;
        }
        atualizarStatusNuvem();
        return true;
      }
      if (config.url) {
        config.url = config.url.replace(/\/rest\/v1\/?$/, '').trim();
      }
      localStorage.setItem(STORAGE_KEY_SUPABASE, JSON.stringify(config));
      localStorage.setItem(STORAGE_KEY_PROVEDOR, 'supabase');
      return inicializarSupabase();
    } catch (e) {
      console.error('Erro ao salvar credenciais do Supabase:', e);
      return false;
    }
  }

  function inicializarSupabase() {
    const config = obterSupabaseConfig();
    if (!config || !config.url || !config.anonKey) {
      supabaseClient = null;
      atualizarStatusNuvem();
      return false;
    }

    if (typeof window.supabase === 'undefined' || typeof window.supabase.createClient !== 'function') {
      console.warn('SDK do Supabase ainda não carregou do CDN.');
      atualizarStatusNuvem();
      return false;
    }

    try {
      const cleanUrl = config.url.replace(/\/rest\/v1\/?$/, '').trim();
      supabaseClient = window.supabase.createClient(cleanUrl, config.anonKey.trim(), {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        }
      });

      // Não permite que eventos internos do SDK do Supabase (persistSession: false) derrubem a sessão assinada do gateway
      supabaseClient.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_IN' && session && session.user && !obterTokenSessao()) {
          definirUsuarioLogado(session.user);
        }
        atualizarStatusNuvem();
      });

      atualizarStatusNuvem();
      return true;
    } catch (err) {
      console.error('Falha ao inicializar Supabase:', err);
      supabaseClient = null;
      atualizarStatusNuvem();
      return false;
    }
  }

  // ==========================================================================
  // VALIDAÇÃO RIGOROSA DE SENHA FORTE (LETRAS MAIÚSCULAS, MINÚSCULAS, NÚMEROS E ESPECIAIS)
  // ==========================================================================
  function validarSenhaForte(senha) {
    const s = (senha || '').trim();
    const temTamanhoMin = s.length >= 8;
    const temMaiuscula = /[A-Z]/.test(s);
    const temMinuscula = /[a-z]/.test(s);
    const temNumero = /[0-9]/.test(s);
    const temEspecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`§±]/.test(s);

    const pontuacao = (temTamanhoMin ? 1 : 0) + 
                      (temMaiuscula ? 1 : 0) + 
                      (temMinuscula ? 1 : 0) + 
                      (temNumero ? 1 : 0) + 
                      (temEspecial ? 1 : 0);

    let nivel = 'fraca';
    if (pontuacao === 5) {
      nivel = 'forte';
    } else if (pontuacao >= 3) {
      nivel = 'media';
    }

    return {
      valida: pontuacao === 5,
      pontuacao,
      nivel,
      criterios: {
        tamanho: temTamanhoMin,
        maiuscula: temMaiuscula,
        minuscula: temMinuscula,
        numero: temNumero,
        especial: temEspecial
      }
    };
  }

  // ==========================================================================
  // AUTENTICAÇÃO CRIPTOGRÁFICA OFICIAL & GESTÃO MULTI-TENANT ISOLADA
  // ==========================================================================
  const STORAGE_KEY_AUTH_USER = 'TEXFY_ERP_AUTH_USER';
  let usuarioAutenticado = null;
  let tenantAuthAtivo = null;

  // Utilitários Criptográficos Nativos (SHA-256 e Salt Determinístico por Tenant)
  async function gerarHashSha256(texto) {
    if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
      const encoder = new TextEncoder();
      const data = encoder.encode(texto);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback caso Web Crypto não esteja disponível
    let h1 = 0xdeadbeef ^ 0, h2 = 0x41c64e6d ^ 0;
    for (let i = 0, ch; i < texto.length; i++) {
      ch = texto.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0') + '0123456789abcdef';
  }

  function gerarSaltAleatorio() {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const arr = new Uint8Array(16);
      crypto.getRandomValues(arr);
      return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return Math.random().toString(36).substring(2) + Date.now().toString(36);
  }

  async function obterTenantIdPorEmail(email) {
    const clean = (email || '').toLowerCase().trim();
    const hash = await gerarHashSha256('tenant_texfy_' + clean);
    return 'tenant_' + hash.substring(0, 24);
  }

  function obterUsuarioLogado() {
    if (isModoDemo()) return null;
    if (usuarioAutenticado) return usuarioAutenticado;
    try {
      // 1. Busca em sessionStorage (sessão da aba ativa)
      let raw = sessionStorage.getItem(STORAGE_KEY_AUTH_USER);
      // 2. Se a aba acabou de ser aberta ou foi descartada durante a noite, restaura da sessão persistente de localStorage
      if (!raw) {
        raw = localStorage.getItem('TEXFY_ERP_PERSISTENT_SESSION');
        if (raw) {
          try { sessionStorage.setItem(STORAGE_KEY_AUTH_USER, raw); } catch (eRestore) {}
        }
      }
      if (raw) {
        const sessao = JSON.parse(raw);
        if (sessao && sessao.user) {
          const tokenSessao = sessao.sessionToken || obterTokenSessao();
          if (tokenSessao && !obterTokenSessao()) {
            salvarTokenSessao(tokenSessao);
          }
          // Blindagem anti-adulteração de localStorage no F12: sincroniza com o payload assinado do token
          const tokenPayload = decodificarPayloadTokenAssinado(tokenSessao);
          if (tokenPayload) {
            if (tokenPayload.exp && Date.now() > tokenPayload.exp) {
              sessionStorage.removeItem(STORAGE_KEY_AUTH_USER);
              localStorage.removeItem('TEXFY_ERP_PERSISTENT_SESSION');
              salvarTokenSessao(null);
              return null;
            }
            sessao.user.tenant_id = tokenPayload.tenant_id;
            sessao.user.email = tokenPayload.email;
            if (!sessao.user.user_metadata) sessao.user.user_metadata = {};
            sessao.user.user_metadata.perfil = tokenPayload.perfil || 'dono';
            sessao.user.user_metadata.tenant_id = tokenPayload.tenant_id;
          }
          usuarioAutenticado = sessao.user;
          if (sessao.auth) {
            tenantAuthAtivo = sessao.auth;
          }
          atualizarVisuaisUsuarioLogado();
          return usuarioAutenticado;
        }
      }
    } catch (e) {
      console.warn('Erro ao restaurar sessão:', e);
    }
    return null;
  }

  function definirUsuarioLogado(user, authData) {
    usuarioAutenticado = user;
    if (authData) {
      tenantAuthAtivo = authData;
    }
    try {
      if (user) {
        // Blindagem rigorosa: Se o usuário precisa trocar a senha temporária, NUNCA persiste sessão liberada
        if (user.precisaTrocarSenha === true || (authData && authData.precisaTrocarSenha === true)) {
          sessionStorage.removeItem(STORAGE_KEY_AUTH_USER);
          localStorage.removeItem('TEXFY_ERP_PERSISTENT_SESSION');
          return;
        }

        const sessao = {
          user: user,
          sessionToken: obterTokenSessao() || null,
          auth: authData || tenantAuthAtivo || null,
          salvoEm: Date.now()
        };
        // Salva em sessionStorage para permitir F5 sem pedir senha
        sessionStorage.setItem(STORAGE_KEY_AUTH_USER, JSON.stringify(sessao));
        // Guarda também de forma persistente para que fechar o navegador não perca o tenant da fábrica
        localStorage.setItem('TEXFY_ERP_PERSISTENT_SESSION', JSON.stringify(sessao));
        // Guarda o e-mail em localStorage para vir pré-preenchido no próximo acesso
        if (user.email) {
          localStorage.setItem('TEXFY_REMEMBERED_EMAIL', user.email);
        }
      } else {
        sessionStorage.removeItem(STORAGE_KEY_AUTH_USER);
        localStorage.removeItem('TEXFY_ERP_PERSISTENT_SESSION');
      }
    } catch (e) {}
    atualizarVisuaisUsuarioLogado();
  }

  function atualizarVisuaisUsuarioLogado() {
    const avatarEl = document.getElementById('sidebarUserAvatar');
    const nameEl = document.getElementById('sidebarUserRole') ? document.getElementById('sidebarUserName') : null;
    const roleEl = document.getElementById('sidebarUserRole');
    const headerNome = document.getElementById('headerEmpresaNome');
    const roleBadgeText = document.getElementById('navbarUserRoleText');

    if (isModoDemo()) {
      if (avatarEl) avatarEl.textContent = 'DEMO';
      if (nameEl) nameEl.textContent = 'Showroom';
      if (roleEl) roleEl.textContent = 'Modo Demonstração';
      if (roleBadgeText) roleBadgeText.textContent = '👑 Dono / Diretor (Demo)';
      if (headerNome) headerNome.textContent = 'Texfy Indústria Têxtil';
      atualizarVisuaisPerfil(PERFIS_PERMISSOES.dono);
      return;
    }

    const user = obterUsuarioLogado();

    if (user) {
      const meta = user.user_metadata || {};
      const nome = meta.full_name || meta.company_name || user.email.split('@')[0];
      const empresa = meta.company_name || 'Minha Confecção';
      const perfilId = meta.perfil || 'dono';
      const perfilObj = PERFIS_PERMISSOES[perfilId] || PERFIS_PERMISSOES.dono;

      if (avatarEl) {
        const iniciais = (nome.replace(/[^a-zA-Z]/g, '').substring(0, 2) || perfilObj.avatar || 'CF').toUpperCase();
        avatarEl.textContent = iniciais;
      }
      if (nameEl) nameEl.textContent = nome;
      if (roleEl) {
        if (perfilId === 'dono') {
          roleEl.textContent = '👑 ' + (meta.role || 'Dono / Diretor');
        } else if (perfilId === 'vendedor') {
          roleEl.textContent = '💼 ' + (meta.role || 'Vendedor Comercial');
        } else {
          roleEl.textContent = '✂️ ' + (meta.role || 'Oficina / Fábrica');
        }
      }
      if (roleBadgeText) {
        roleBadgeText.textContent = perfilObj.cargo || perfilObj.nome;
      }
      if (headerNome && meta.company_name) {
        headerNome.textContent = meta.company_name;
      }
      atualizarVisuaisPerfil(perfilObj);
    } else if (isModoDemo()) {
      if (avatarEl) avatarEl.textContent = 'DEMO';
      if (nameEl) nameEl.textContent = 'Showroom';
      if (roleEl) roleEl.textContent = 'Modo Demonstração';
      if (roleBadgeText) roleBadgeText.textContent = '👑 Dono / Diretor (Demo)';
    }
  }

  async function fazerLogin(email, senha) {
    let cleanEmail = String(email || '').trim().toLowerCase();
    cleanEmail = cleanEmail
      .replace(/@(gmail|hotmail|outlook|yahoo)\.co[rn]$/i, '@$1.com')
      .replace(/@(gmail|hotmail|outlook|yahoo)\.com\.b[rn]$/i, '@$1.com.br');

    const senhaStr = String(senha || '');

    if (!cleanEmail || !senhaStr) {
      return { sucesso: false, erro: 'Por favor, informe seu e-mail e senha de acesso.' };
    }

    // Login Teste Especial para Desenvolvimento Local (localhost)
    const isLocalhostEnv = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    if (isLocalhostEnv && cleanEmail === 'admin@teste.com' && (senhaStr === '123456' || senhaStr === 'admin123')) {
      const userTeste = {
        id: 'tenant_teste_local',
        tenant_id: 'tenant_teste_local',
        email: cleanEmail,
        user_metadata: {
          company_name: 'Confecção Teste Local',
          full_name: 'Administrador Teste',
          phone: '(11) 99999-9999',
          perfil: 'dono',
          role: 'Dono / Diretor',
          tenant_id: 'tenant_teste_local'
        }
      };
      salvarEmpresaConfig({
        nomeFantasia: 'Confecção Modelo Teste',
        razaoSocial: 'Confecção Modelo Teste Ltda',
        cnpj: '00.000.000/0001-99',
        telefone: '(11) 99999-9999'
      });
      definirPerfilAtivo('dono');
      definirUsuarioLogado(userTeste, null);
      return { sucesso: true, user: userTeste, precisaTrocarSenha: false };
    }


    // Camada 0 (BLINDAGEM BANCÁRIA): Autenticação exclusiva via Gateway Serverless (/api/erp-security)
    // Nunca expõe hashes de senha nem acessa o banco diretamente do navegador!
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) {
      registrarBloqueioLocalSemApi('Login');
      return {
        sucesso: false,
        erro: 'API /api/erp-security indisponível em localhost (dev-server local). Use admin@teste.com / 123456 para testes locais ou rode via Vercel CLI apontando para um banco de testes.'
      };
    }

    try {
      const resp = await fetch('/api/erp-security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', email: cleanEmail, senha: senhaStr })
      });
      if (resp && resp.status !== 404) {
        const resData = await resp.json().catch(() => ({}));
        if (resp.ok && resData && resData.sucesso) {
          if (resData.sessionToken) salvarTokenSessao(resData.sessionToken);
          if (resData.empresa) salvarEmpresaConfig(resData.empresa);
          const perfilId = resData.user?.user_metadata?.perfil || 'dono';
          definirPerfilAtivo(perfilId);
          definirUsuarioLogado(resData.user, null);
          return resData;
        }
        if (resp.status >= 500) {
          return {
            sucesso: false,
            statusHttp: resp.status,
            codigo: resData?.codigo || 'server_error',
            erro: resData?.erro || `Erro temporário no servidor de autenticação (HTTP ${resp.status}). Tente novamente em instantes.`
          };
        }
        if (resp.status === 429) {
          return {
            sucesso: false,
            statusHttp: 429,
            codigo: resData?.codigo || 'rate_limit_exceeded',
            erro: resData?.erro || 'Muitas tentativas seguidas. Aguarde alguns minutos por segurança.'
          };
        }
        if (resp.status === 403) {
          return {
            sucesso: false,
            statusHttp: 403,
            codigo: resData?.codigo || 'forbidden',
            bloqueado: Boolean(resData?.bloqueado),
            erro: resData?.erro || 'Seu acesso está bloqueado ou inativo. Entre em contato com o suporte.'
          };
        }
        if (resp.status === 401) {
          return {
            sucesso: false,
            statusHttp: 401,
            codigo: resData?.codigo || 'invalid_credentials',
            erro: resData?.erro || 'E-mail ou senha incorretos.'
          };
        }
        return {
          sucesso: false,
          statusHttp: resp.status,
          codigo: resData?.codigo || 'http_error',
          bloqueado: Boolean(resData?.bloqueado),
          erro: resData?.erro || `Falha na autenticação (HTTP ${resp.status}). Tente novamente.`
        };
      }
      if (resp && resp.status === 404 && isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi('Login');
        return {
          sucesso: false,
          erro: 'API /api/erp-security indisponível em localhost (404). Acesso direto à produção bloqueado. Use admin@teste.com / 123456 para testes locais.'
        };
      }
    } catch (errGateway) {
      if (isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi('Login');
        return {
          sucesso: false,
          erro: 'API /api/erp-security offline em localhost. Acesso direto à produção bloqueado.'
        };
      }
      console.warn('Gateway /api/erp-security indisponível:', errGateway);
      return {
        sucesso: false,
        statusHttp: 0,
        erro: 'Não foi possível conectar ao servidor de autenticação (falha de rede ou timeout). Tente novamente.'
      };
    }

    // Em localhost/offline com colaboradores salvos apenas localmente no dispositivo
    if (isAmbienteLocalhost()) {
      try {
        const localDbRaw = localStorage.getItem('texfy_erp_prod_v8') || localStorage.getItem('texpro_erp_prod_v8');
        if (localDbRaw) {
          const localDb = JSON.parse(localDbRaw);
          if (localDb && Array.isArray(localDb.equipe)) {
            const colab = localDb.equipe.find(c => (c.email || '').toLowerCase().trim() === cleanEmail);
            if (colab) {
              if (colab.status && colab.status.toLowerCase() === 'inativo') {
                return { sucesso: false, erro: 'Este usuário está inativo no sistema. Contate a diretoria da empresa.' };
              }

              let senhaCorreta = false;
              if (colab.auth && colab.auth.salt && colab.auth.hash) {
                const testHash = await gerarHashSha256(colab.auth.salt + ':' + senhaStr);
                if (testHash === colab.auth.hash) senhaCorreta = true;
              } else if (colab.senha && colab.senha === senhaStr) {
                senhaCorreta = true;
              } else if (!colab.auth && !colab.senha && (senhaStr === 'Texfy@2026' || senhaStr === 'Temp@2026')) {
                senhaCorreta = true;
                colab.precisaTrocarSenha = true;
              }

              if (senhaCorreta) {
                const emp = obterEmpresaConfig();
                const perfilEscolhido = colab.perfil || (colab.nivelAcesso === 'Admin' ? 'dono' : (colab.nivelAcesso === 'Comercial' ? 'vendedor' : 'oficina'));
                const tId = localStorage.getItem('TEXFY_ERP_TENANT_ID') || 'local';
                const userObj = {
                  id: colab.id,
                  tenant_id: tId,
                  email: cleanEmail,
                  colaboradorId: colab.id,
                  precisaTrocarSenha: colab.precisaTrocarSenha === true,
                  user_metadata: {
                    company_name: emp.nomeFantasia || emp.razaoSocial || 'Minha Confecção',
                    full_name: colab.nome,
                    phone: colab.telefone || '',
                    perfil: perfilEscolhido,
                    role: colab.cargo || perfilEscolhido,
                    tenant_id: tId
                  }
                };
                definirPerfilAtivo(perfilEscolhido);
                definirUsuarioLogado(userObj, colab.auth || null);

                return {
                  sucesso: true,
                  user: userObj,
                  colaborador: colab,
                  colaboradorId: colab.id,
                  tenant_id: tId,
                  precisaTrocarSenha: colab.precisaTrocarSenha === true
                };
              } else {
                return { sucesso: false, erro: 'E-mail ou senha incorretos. Verifique sua senha.' };
              }
            }
          }
        }
      } catch (e) {}
    }

    return {
      sucesso: false,
      erro: 'Não foi possível autenticar via /api/erp-security. Verifique sua conexão ou credenciais.'
    };
  }

  async function atualizarSenhaColaborador(colaboradorId, novaSenha, tenantIdOpcional) {
    if (!colaboradorId || !novaSenha || novaSenha.length < 6) {
      return { sucesso: false, erro: 'A nova senha deve ter no mínimo 6 caracteres.' };
    }

    // Blindagem Servidor: Troca de senha exclusiva via /api/erp-security
    const sessionToken = obterTokenSessao();
    if (sessionToken && !(isAmbienteLocalhost() && gatewayApiIndisponivelLocal)) {
      try {
        const empLocal = obterEmpresaConfig();
        const dbLocal = (window.ERP && typeof window.ERP.obterDb === 'function') ? window.ERP.obterDb() : null;
        const resp = await fetch('/api/erp-security', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Texfy-Token': sessionToken },
          body: JSON.stringify({
            action: 'update_password',
            sessionToken,
            colaboradorId,
            novaSenha,
            nomeEmpresa: empLocal?.nomeFantasia || empLocal?.razaoSocial,
            empresa: empLocal,
            db: dbLocal
          })
        });
        if (resp && resp.status === 404 && isAmbienteLocalhost()) {
          registrarBloqueioLocalSemApi('Troca de senha');
        } else if (resp && resp.ok) {
          const resData = await resp.json().catch(() => ({}));
          if (resData && resData.sucesso) {
            if (resData.sessionToken) salvarTokenSessao(resData.sessionToken);
            if (resData.empresa) salvarEmpresaConfig(resData.empresa);
            const userAtual = obterUsuarioLogado();
            if (userAtual) {
              userAtual.precisaTrocarSenha = false;
              userAtual.primeiroAcessoDono = false;
              definirUsuarioLogado(userAtual, null);
            }
            return { sucesso: true };
          }
          return { sucesso: false, erro: resData?.erro || 'Erro ao atualizar senha no servidor.' };
        } else if (resp) {
          const errData = await resp.json().catch(() => ({}));
          return {
            sucesso: false,
            statusHttp: resp.status,
            erro: errData?.erro || `Falha ao atualizar senha no servidor (HTTP ${resp.status}).`
          };
        }
      } catch (eApi) {
        if (isAmbienteLocalhost()) {
          registrarBloqueioLocalSemApi('Troca de senha');
        } else {
          console.warn('Aviso ao atualizar senha via gateway:', eApi);
          return { sucesso: false, erro: 'Falha de comunicação ao atualizar senha no servidor.' };
        }
      }
    }

    if (!isAmbienteLocalhost()) {
      return { sucesso: false, erro: 'Sessão inválida ou servidor indisponível para atualização segura de senha.' };
    }

    const salt = Math.random().toString(36).substring(2) + Date.now().toString(36);
    const hash = await gerarHashSha256(salt + ':' + novaSenha);
    const novaAuth = { salt, hash };

    // Atualiza apenas no banco local (sandbox localhost) sem gravar diretamente no Supabase de produção
    try {
      if (window.ERP && typeof window.ERP.obterDb === 'function') {
        const dbLocal = window.ERP.obterDb();
        if (dbLocal && Array.isArray(dbLocal.equipe)) {
          const colab = dbLocal.equipe.find(u => u.id === colaboradorId);
          if (colab) {
            colab.auth = novaAuth;
            colab.precisaTrocarSenha = false;
            colab.senhaAlteradaEm = new Date().toISOString();
            delete colab.senha;
            delete colab.senhaTemporaria;
          }
        }
      }
      const raw = localStorage.getItem('texfy_erp_prod_v8') || localStorage.getItem('texpro_erp_prod_v8');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.equipe)) {
          const colab = parsed.equipe.find(u => u.id === colaboradorId);
          if (colab) {
            colab.auth = novaAuth;
            colab.precisaTrocarSenha = false;
            colab.senhaAlteradaEm = new Date().toISOString();
            delete colab.senha;
            delete colab.senhaTemporaria;
            localStorage.setItem('texfy_erp_prod_v8', JSON.stringify(parsed));
          }
        }
      }
    } catch (e) {
      console.warn('Aviso ao atualizar senha local:', e);
    }

    return { sucesso: true, auth: novaAuth };
  }

  async function cadastrarConfeccao(dados) {
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) {
      registrarBloqueioLocalSemApi('Cadastro');
      return {
        sucesso: false,
        erro: 'API /api/erp-security indisponível em localhost. Cadastro direto na nuvem bloqueado por isolamento de ambiente.'
      };
    }

    const cleanEmail = (dados.email || '').toLowerCase().trim();
    const nomeEmpresa = (dados.nomeEmpresa || '').trim();
    const nomeResponsavel = (dados.nomeResponsavel || '').trim();
    const whatsapp = (dados.whatsapp || '').trim();
    const senha = dados.senha || '';

    // 1. Validação rigorosa de senha forte
    const validacaoSenha = validarSenhaForte(senha);
    if (!validacaoSenha.valida) {
      return {
        sucesso: false,
        erro: 'A senha escolhida não atende a todos os critérios de segurança (mínimo 8 caracteres, maiúscula, minúscula, número e caractere especial).'
      };
    }

    // 1.5 Blindagem Servidor: Cadastro exclusivo via /api/erp-security (com service_role no servidor)
    try {
      const bancoLimpoInit = (typeof window !== 'undefined' && window.ERP_INITIAL_DATA)
        ? JSON.parse(JSON.stringify(window.ERP_INITIAL_DATA))
        : { pedidos: [] };
      bancoLimpoInit.pedidos = [];
      bancoLimpoInit.ordensServico = [];
      bancoLimpoInit.lancamentosFinanceiros = [];
      bancoLimpoInit.quarentena = [];
      bancoLimpoInit.clientes = [];
      bancoLimpoInit.despesasFixas = [];
      bancoLimpoInit.nestingFila = [];
      bancoLimpoInit.notasFiscais = [];
      bancoLimpoInit.compras = [];
      bancoLimpoInit.prestadores = [];

      const resp = await fetch('/api/erp-security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          email: cleanEmail,
          nomeEmpresa,
          nomeResponsavel,
          whatsapp,
          senha,
          bancoInicial: bancoLimpoInit
        })
      });
      if (resp && resp.status === 404 && isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi('Cadastro');
        return {
          sucesso: false,
          erro: 'API /api/erp-security indisponível em localhost (404). Cadastro direto na produção bloqueado por isolamento de ambiente.'
        };
      }
      if (resp) {
        const resData = await resp.json().catch(() => ({}));
        if (resp.ok && resData && resData.sucesso) {
          if (resData.sessionToken) salvarTokenSessao(resData.sessionToken);
          if (resData.empresa) salvarEmpresaConfig(resData.empresa);
          definirPerfilAtivo('dono');
          definirUsuarioLogado(resData.user, null);
          return { sucesso: true, user: resData.user };
        }
        return { sucesso: false, erro: resData?.erro || 'Não foi possível concluir o cadastro no servidor.' };
      }
    } catch (eReg) {
      if (isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi('Cadastro');
        return {
          sucesso: false,
          erro: 'API /api/erp-security indisponível em localhost. Cadastro direto na nuvem bloqueado.'
        };
      }
      console.warn('Aviso ao cadastrar via gateway:', eReg);
    }

    return {
      sucesso: false,
      erro: 'Gateway de cadastro indisponível. Verifique sua conexão e tente novamente.'
    };
  }

  async function reenviarEmailConfirmacao(email) {
    if (!supabaseClient) inicializarSupabase();
    if (!supabaseClient) return false;
    try {
      const { error } = await supabaseClient.auth.resend({
        type: 'signup',
        email: (email || '').trim()
      });
      return !error;
    } catch (e) {
      return false;
    }
  }

  async function fazerLogout() {
    // 1. Força gravação imediata na nuvem antes de sair se houver dados locais não sincronizados
    try {
      const dbLocal = (window.ERP && typeof window.ERP.obterDb === 'function') ? window.ERP.obterDb() : null;
      if (dbLocal && !isModoDemo()) {
        await sincronizarImediatoComNuvem(dbLocal);
      }
    } catch (eSync) {
      console.warn('Aviso ao sincronizar antes de logout:', eSync);
    }

    definirUsuarioLogado(null);
    salvarTokenSessao(null);
    tenantAuthAtivo = null;
    if (supabaseClient) {
      try {
        await supabaseClient.auth.signOut();
      } catch (e) {}
    }
    try {
      localStorage.removeItem('TEXFY_ERP_PERSISTENT_SESSION');
      localStorage.removeItem('TEXFY_ERP_USER_SESSION');
      localStorage.removeItem(STORAGE_KEY_AUTH_USER);
      localStorage.removeItem(STORAGE_KEY_EMPRESA);
      sessionStorage.clear();
    } catch (e) {}
    window.location.reload();
  }

  async function carregarBancoTenant(onSucesso) {
    if (isModoDemo()) return null;
    if (isSandboxIaAtivo() && localStorage.getItem('TEXFY_SANDBOX_IA_ATIVO') === '1') {
      console.log('[SANDBOX IA] Carga remota ignorada para preservar dados fictícios locais.');
      return null;
    }
    const tenantId = obterTenantId();
    if (!tenantId) return null;
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) {
      registrarBloqueioLocalSemApi('Carga do banco');
      return null;
    }

    // Camada Segura (/api/erp-security): Filtra dados financeiros por cargo no servidor e oculta hashes
    const sessionToken = await garantirTokenSessao();
    if (!sessionToken && navigator.onLine && !isAmbienteLocalhost()) {
      tratarSessaoExpiradaPreservandoDados(true);
      return { __erroAuth: true };
    }
    if (sessionToken && navigator.onLine) {
      try {
        const resp = await fetch('/api/erp-security', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Texfy-Token': sessionToken },
          body: JSON.stringify({ action: 'load_tenant', sessionToken })
        });
        if (resp && resp.status === 404 && isAmbienteLocalhost()) {
          registrarBloqueioLocalSemApi('Carga do banco');
          return null;
        }
        if (resp && resp.status === 401) {
          tratarSessaoExpiradaPreservandoDados(true);
          return { __erroAuth: true };
        }
        if (!resp || !resp.ok) {
          registrarFalhaSync(resp ? resp.status : 0, 'Não foi possível carregar dados atualizados da nuvem.', null);
          return null;
        }
        const resData = await resp.json();
        if (resData && resData.sessionToken) {
          salvarTokenSessao(resData.sessionToken);
        }
        if (resData && resData.sucesso && resData.found && resData.db) {
          if (resData.empresa) salvarEmpresaConfig(resData.empresa);
          if (resData.perfilAssinado) definirPerfilAtivo(resData.perfilAssinado);
          ultimaAtualizacaoRemota = Number(resData.ultima_atualizacao_ms) || Date.now();
          let dbFinal = resData.db;
          let precisaSubirParaNuvem = temSyncPendente(tenantId);
          try {
            const chaveTenant = 'texfy_erp_tenant_' + tenantId;
            const rawLocal = localStorage.getItem(chaveTenant) || localStorage.getItem('texfy_erp_prod_v8');
            if (rawLocal) {
              const dbLocal = JSON.parse(rawLocal);
              if (dbLocal && Array.isArray(dbLocal.pedidos)) {
                if (!precisaSubirParaNuvem) {
                  precisaSubirParaNuvem = temAlteracoesLocaisNaoNaNuvem(dbLocal, resData.db);
                }
                dbFinal = fundirBancosCompletos(dbLocal, resData.db);
              }
            }
          } catch (eLoc) {}
          estadoSyncNuvem = { status: 'ok', codigoHttp: 200, mensagem: '', timestamp: Date.now(), payloadBytes: 0 };
          ocultarBannerStatusNuvem();
          atualizarStatusNuvem();
          if (typeof onSucesso === 'function') onSucesso(dbFinal, { precisaSubirParaNuvem });
          return dbFinal;
        }
      } catch (eSec) {
        if (isAmbienteLocalhost()) {
          registrarBloqueioLocalSemApi('Carga do banco');
        } else {
          console.warn('Aviso ao carregar tenant via gateway seguro:', eSec);
          registrarFalhaSync(0, 'Sem conexão para carregar dados da nuvem. Exibindo dados locais.', null);
        }
      }
    }

    return null;
  }

  // --- FIREBASE CONFIG (LEGACY / FALLBACK) ---
  function obterFirebaseConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_FIREBASE) || localStorage.getItem('TEXPRO_ERP_FIREBASE_CONFIG');
      if (raw) return JSON.parse(raw);
    } catch (e) {
      console.warn('Erro ao carregar credenciais do Firebase:', e);
    }
    if (window.TEXFY_FIREBASE_CONFIG || window.TEXPRO_FIREBASE_CONFIG) {
      return window.TEXFY_FIREBASE_CONFIG || window.TEXPRO_FIREBASE_CONFIG;
    }
    return null;
  }

  function salvarFirebaseConfig(config) {
    try {
      if (!config) {
        localStorage.removeItem(STORAGE_KEY_FIREBASE);
        firestoreDb = null;
        if (unsubscribeRealtimeFirebase) unsubscribeRealtimeFirebase();
        atualizarStatusNuvem();
        return true;
      }
      localStorage.setItem(STORAGE_KEY_FIREBASE, JSON.stringify(config));
      localStorage.setItem(STORAGE_KEY_PROVEDOR, 'firebase');
      return inicializarFirebase();
    } catch (e) {
      console.error('Erro ao salvar credenciais do Firebase:', e);
      return false;
    }
  }

  function inicializarFirebase() {
    const config = obterFirebaseConfig();
    if (!config || !config.apiKey || !config.projectId) {
      firestoreDb = null;
      atualizarStatusNuvem();
      return false;
    }

    if (typeof firebase === 'undefined') {
      console.warn('SDK do Firebase ainda não carregou.');
      atualizarStatusNuvem();
      return false;
    }

    try {
      if (!firebase.apps || !firebase.apps.length) {
        firebase.initializeApp(config);
      }
      firestoreDb = firebase.firestore();
      atualizarStatusNuvem();
      return true;
    } catch (err) {
      console.error('Falha ao inicializar Firebase:', err);
      firestoreDb = null;
      atualizarStatusNuvem();
      return false;
    }
  }

  // --- TENANT & PROVEDORES (ISOLAMENTO MULTI-TENANT RIGOROSO POR USUÁRIO) ---
  function obterTenantId() {
    if (isModoDemo()) {
      return 'empresa_demo_showroom';
    }
    const user = obterUsuarioLogado();
    if (user) {
      if (user.tenant_id) return user.tenant_id;
      if (user.id) {
        if (user.id.startsWith('tenant_')) return user.id;
        return 'tenant_' + user.id.replace(/-/g, '_');
      }
    }
    return null; // NUNCA retorna fallback de outra empresa! Se não estiver logado, é null.
  }

  function isGatewayDisponivel() {
    if (isModoDemo()) return false;
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) return false;
    return Boolean(obterTokenSessao()) || !isAmbienteLocalhost();
  }

  function obterProvedorAtivo() {
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) return 'local';
    const pref = localStorage.getItem(STORAGE_KEY_PROVEDOR);
    if (pref === 'supabase' && supabaseClient) return 'supabase';
    if (pref === 'firebase' && firestoreDb) return 'firebase';
    if (supabaseClient) return 'supabase';
    if (firestoreDb) return 'firebase';
    if (isGatewayDisponivel()) return 'gateway';
    return 'local';
  }

  function isNuvemAtiva() {
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) return false;
    return (supabaseClient !== null || firestoreDb !== null || Boolean(obterTokenSessao())) && navigator.onLine;
  }

  // ==========================================================================
  // MOTOR DE FUSÃO INTELIGENTE BIDIRECIONAL & PREVENÇÃO TOTAL DE PERDA DE DADOS
  // ==========================================================================
  function preservarMockupsMesclado(mesclado, itemLocal, itemRemoto) {
    if (!mesclado || typeof mesclado !== 'object' || mesclado.mockupRemovidoExplicitamente) return mesclado;
    const mockValido = (v) => typeof v === 'string' && v.trim().length > 0;
    if (!mockValido(mesclado.mockupUrl)) {
      const origem = (itemLocal && mockValido(itemLocal.mockupUrl)) ? itemLocal
        : (itemRemoto && mockValido(itemRemoto.mockupUrl)) ? itemRemoto : null;
      if (origem) {
        mesclado.mockupUrl = origem.mockupUrl;
        if (origem.mockupUploadPersonalizado) mesclado.mockupUploadPersonalizado = true;
      }
    }
    if (Array.isArray(mesclado.itens)) {
      mesclado.itens = mesclado.itens.map((it, idx) => {
        if (!it || typeof it !== 'object' || mockValido(it.mockupUrl)) return it;
        const mLoc = itemLocal && Array.isArray(itemLocal.itens) ? itemLocal.itens[idx] : null;
        const mRem = itemRemoto && Array.isArray(itemRemoto.itens) ? itemRemoto.itens[idx] : null;
        const origemIt = (mLoc && mockValido(mLoc.mockupUrl)) ? mLoc
          : (mRem && mockValido(mRem.mockupUrl)) ? mRem : null;
        if (origemIt) {
          const copia = Object.assign({}, it, { mockupUrl: origemIt.mockupUrl });
          if (origemIt.mockupUploadPersonalizado) copia.mockupUploadPersonalizado = true;
          return copia;
        }
        return it;
      });
    }
    return mesclado;
  }

  function fundirColecaoPorId(localLista = [], remotaLista = [], chaveId = 'id', excluidosSet = null) {
    if (!Array.isArray(localLista)) localLista = [];
    if (!Array.isArray(remotaLista)) remotaLista = [];

    const ehExcluido = (it) => {
      if (!it || typeof it !== 'object' || !excluidosSet || excluidosSet.size === 0) return false;
      if (it.id != null && excluidosSet.has(String(it.id))) return true;
      if (it.numero != null && excluidosSet.has('num:' + it.numero)) return true;
      return false;
    };

    const mapa = new Map();
    const chavePorNumero = new Map();

    // 1. Carrega itens da nuvem
    remotaLista.forEach(item => {
      if (!item || ehExcluido(item)) return;
      const id = String(item[chaveId] || item.numero || item.id || JSON.stringify(item));
      mapa.set(id, item);
      if (item.numero != null) chavePorNumero.set(String(item.numero), id);
    });

    // 2. Mescla itens locais de forma não-destrutiva
    localLista.forEach(item => {
      if (!item || ehExcluido(item)) return;
      let id = String(item[chaveId] || item.numero || item.id || JSON.stringify(item));
      if (!mapa.has(id) && item.numero != null && chavePorNumero.has(String(item.numero))) {
        id = chavePorNumero.get(String(item.numero));
      }
      const existente = mapa.get(id);
      if (!existente) {
        // Pedido/item novo inserido neste dispositivo
        mapa.set(id, item);
      } else {
        // Se existe em ambos, preserva o mais recente e respeita soft-delete
        const tsLocal = item.ultimaModificacaoMs || item.updatedAtMs || 0;
        const tsRemoto = existente.ultimaModificacaoMs || existente.updatedAtMs || 0;
        let mesclado;
        if (item.deletado === true && (item.deletadoEm || 0) >= tsRemoto) {
          mesclado = Object.assign({}, existente, item);
        } else if (existente.deletado === true && (existente.deletadoEm || 0) >= tsLocal) {
          mesclado = Object.assign({}, item, existente);
        } else if (tsLocal > tsRemoto) {
          mesclado = Object.assign({}, existente, item);
        } else if (tsRemoto > tsLocal) {
          mesclado = Object.assign({}, item, existente);
        } else {
          // Se ambos têm mesmo timestamp (ou 0), prioriza o estado mais avançado
          mesclado = Object.assign({}, existente, item);
        }
        mesclado = preservarMockupsMesclado(mesclado, item, existente);
        const vencedorTs = (tsLocal >= tsRemoto) ? item : existente;
        const outroTs = (vencedorTs === item) ? existente : item;
        if (!Array.isArray(mesclado.parcelas_detalhadas) || mesclado.parcelas_detalhadas.length === 0) {
          const parcPreserv = (Array.isArray(vencedorTs.parcelas_detalhadas) && vencedorTs.parcelas_detalhadas.length > 0)
            ? vencedorTs.parcelas_detalhadas
            : ((Array.isArray(outroTs.parcelas_detalhadas) && outroTs.parcelas_detalhadas.length > 0) ? outroTs.parcelas_detalhadas : null);
          if (parcPreserv) mesclado.parcelas_detalhadas = parcPreserv;
        }
        if (mesclado.entrada_valor == null && (vencedorTs.entrada_valor != null || outroTs.entrada_valor != null)) {
          mesclado.entrada_valor = vencedorTs.entrada_valor ?? outroTs.entrada_valor;
        }
        if (!mesclado.entrada_forma && (vencedorTs.entrada_forma || outroTs.entrada_forma)) {
          mesclado.entrada_forma = vencedorTs.entrada_forma || outroTs.entrada_forma;
        }
        if (!mesclado.entrada_data && (vencedorTs.entrada_data || outroTs.entrada_data)) {
          mesclado.entrada_data = vencedorTs.entrada_data || outroTs.entrada_data;
        }
        if (!mesclado.pagamentoDetalhes && (vencedorTs.pagamentoDetalhes || outroTs.pagamentoDetalhes)) {
          mesclado.pagamentoDetalhes = vencedorTs.pagamentoDetalhes || outroTs.pagamentoDetalhes;
        }
        // BLINDAGEM ANTI-REGRESSÃO DE QUARENTENA: Se o pedido já foi aprovado em local OU remoto, NUNCA volta para Quarentena!
        if (item.quarentenaAprovada === true || existente.quarentenaAprovada === true ||
            (item.status && item.status !== 'Quarentena' && existente.status === 'Quarentena') ||
            (existente.status && existente.status !== 'Quarentena' && item.status === 'Quarentena')) {
          const aprovadoRef = (item.quarentenaAprovada === true || (item.status && item.status !== 'Quarentena')) ? item : existente;
          if (mesclado.status === 'Quarentena' && aprovadoRef.status && aprovadoRef.status !== 'Quarentena') {
            mesclado.status = aprovadoRef.status;
            mesclado.etapaProducao = aprovadoRef.etapaProducao || 'Corte';
            mesclado.quarentenaAprovada = true;
            mesclado.dataQuarentenaAprovada = aprovadoRef.dataQuarentenaAprovada || new Date().toISOString().split('T')[0];
          }
        }

        // Reconciliação não-destrutiva de grade se o pedido possui modelos configurados
        if (Array.isArray(mesclado.itens) && mesclado.itens.length > 0) {
          let somaItens = 0;
          const gradeCalc = { total: 0 };
          let temGradeValida = false;
          mesclado.itens.forEach(it => {
            if (it && it.grade && typeof it.grade === 'object') {
              const tot = parseInt(it.grade.total, 10) || 0;
              let somaK = 0;
              Object.keys(it.grade).forEach(k => {
                if (k === 'total') return;
                const q = parseInt(it.grade[k], 10) || 0;
                if (q > 0) {
                  somaK += q;
                  gradeCalc[k] = (gradeCalc[k] || 0) + q;
                }
              });
              const ef = tot > 0 ? tot : somaK;
              if (ef > 0) {
                temGradeValida = true;
                somaItens += ef;
              }
            }
          });
          if (temGradeValida && somaItens > 0) {
            gradeCalc.total = somaItens;
            if (!mesclado.grade || (parseInt(mesclado.grade.total, 10) || 0) !== somaItens) {
              mesclado.grade = gradeCalc;
              mesclado.quantidadeTotal = somaItens;
            }
          }
        }

        mapa.set(id, mesclado);
      }
    });

    return Array.from(mapa.values());
  }

  function fundirBancosCompletos(local, remoto) {
    if (!local && !remoto) return { pedidos: [], clientes: [] };
    if (local) delete local.primeResetProducaoDefinitivo;
    if (remoto) delete remoto.primeResetProducaoDefinitivo;
    if (!remoto) return local;
    if (!local) return remoto;

    const base = Object.assign({}, remoto, local);
    delete base.primeResetProducaoDefinitivo;

    const excluidosGlobaisSet = new Set([
      ...(Array.isArray(local.registrosExcluidosIds) ? local.registrosExcluidosIds : []),
      ...(Array.isArray(remoto.registrosExcluidosIds) ? remoto.registrosExcluidosIds : [])
    ].map(x => String(x)));
    base.registrosExcluidosIds = Array.from(excluidosGlobaisSet).slice(-1000);

    // Fusão blindada de todas as coleções operacionais
    base.pedidos = fundirColecaoPorId(local.pedidos, remoto.pedidos, 'id', excluidosGlobaisSet);
    base.clientes = fundirColecaoPorId(local.clientes, remoto.clientes, 'id', excluidosGlobaisSet);
    base.ordensServico = fundirColecaoPorId(local.ordensServico, remoto.ordensServico, 'id', excluidosGlobaisSet);
    base.lancamentosFinanceiros = fundirColecaoPorId(local.lancamentosFinanceiros, remoto.lancamentosFinanceiros, 'id', excluidosGlobaisSet);
    base.quarentena = fundirColecaoPorId(local.quarentena, remoto.quarentena, 'id', excluidosGlobaisSet);
    base.despesasFixas = fundirColecaoPorId(local.despesasFixas, remoto.despesasFixas, 'id', excluidosGlobaisSet);
    base.compras = fundirColecaoPorId(local.compras, remoto.compras, 'id', excluidosGlobaisSet);
    base.costureiras = fundirColecaoPorId(local.costureiras, remoto.costureiras, 'id', excluidosGlobaisSet);
    base.prestadores = fundirColecaoPorId(local.prestadores, remoto.prestadores, 'id', excluidosGlobaisSet);
    base.equipe = fundirColecaoPorId(local.equipe, remoto.equipe, 'id', excluidosGlobaisSet);
    const excluidosProdSet = new Set([
      ...(Array.isArray(local.produtosExcluidosIds) ? local.produtosExcluidosIds : []),
      ...(Array.isArray(remoto.produtosExcluidosIds) ? remoto.produtosExcluidosIds : [])
    ]);
    base.produtosExcluidosIds = Array.from(excluidosProdSet);
    base.produtosBase = fundirColecaoPorId(local.produtosBase, remoto.produtosBase, 'id', excluidosGlobaisSet).filter(p => !excluidosProdSet.has(p.id));
    base.estoque = fundirColecaoPorId(local.estoque, remoto.estoque, 'id', excluidosGlobaisSet);
    // Se na nuvem as notas foram expurgadas/revertidas (length === 0), respeita a nuvem
    if (Array.isArray(remoto.notasFiscais) && remoto.notasFiscais.length === 0) {
      base.notasFiscais = [];
      if (local) local.notasFiscais = [];
    } else {
      base.notasFiscais = fundirColecaoPorId(local.notasFiscais, remoto.notasFiscais, 'id', excluidosGlobaisSet);
    }

    if (!base.configFiscal) base.configFiscal = {};
    if (local && local.configFiscal && local.configFiscal.proximoNumero) {
      base.configFiscal.proximoNumero = local.configFiscal.proximoNumero;
    } else if (remoto && remoto.configFiscal && remoto.configFiscal.proximoNumero) {
      base.configFiscal.proximoNumero = remoto.configFiscal.proximoNumero;
    }
    // BLINDAGEM FISCAL: O próximo número de emissão NUNCA pode ser menor ou igual a uma nota já autorizada
    const maxNfEmitida = (base.notasFiscais || []).reduce((max, n) => Math.max(max, parseInt(n.numero, 10) || 0), 0);
    if (maxNfEmitida > 0) {
      base.configFiscal.proximoNumero = Math.max(parseInt(base.configFiscal.proximoNumero, 10) || 1, maxNfEmitida + 1);
    }

    // BLINDAGEM DE NUMERAÇÃO MONOTÔNICA: Contadores de Pedido/Orçamento nunca regridem no sync
    base.config = Object.assign({}, (remoto && remoto.config) || {}, (local && local.config) || {});
    const maxPedNum = (base.pedidos || []).reduce((m, p) => Math.max(m, parseInt(p && p.numero, 10) || 0), 100);
    const maxOsNum = (base.ordensServico || []).reduce((m, o) => Math.max(m, parseInt(o && (o.pedidoNumero || o.numeroPedido), 10) || 0), 100);
    const maxNfeNum = (base.notasFiscais || []).reduce((m, nf) => Math.max(m, parseInt(nf && (nf.pedidoNumero || nf.numeroPedido), 10) || 0), 100);
    const pisoContadores = Math.max(
      100,
      maxPedNum,
      maxOsNum,
      maxNfeNum,
      parseInt(local?.config?.ultimoNumeroPedido, 10) || 0,
      parseInt(remoto?.config?.ultimoNumeroPedido, 10) || 0,
      parseInt(local?.config?.ultimoNumeroOrcamento, 10) || 0,
      parseInt(remoto?.config?.ultimoNumeroOrcamento, 10) || 0
    );
    base.config.ultimoNumeroPedido = pisoContadores;
    base.config.ultimoNumeroOrcamento = pisoContadores;

    // Catálogos e estoques
    if (!Array.isArray(base.produtosBase) || base.produtosBase.length === 0) {
      base.produtosBase = remoto.produtosBase || local.produtosBase || [];
    }
    if (!Array.isArray(base.estoque) || base.estoque.length === 0) {
      base.estoque = remoto.estoque || local.estoque || [];
    }

    // Mantém o banco local sempre sincronizado com as coleções completas fundidas
    if (local) {
      if (Array.isArray(base.pedidos)) local.pedidos = base.pedidos;
      if (Array.isArray(base.clientes)) local.clientes = base.clientes;
      if (Array.isArray(base.lancamentosFinanceiros)) local.lancamentosFinanceiros = base.lancamentosFinanceiros;
      if (Array.isArray(base.ordensServico)) local.ordensServico = base.ordensServico;
      if (Array.isArray(base.notasFiscais)) local.notasFiscais = base.notasFiscais;
      if (Array.isArray(base.produtosBase)) local.produtosBase = base.produtosBase;
      if (Array.isArray(base.estoque)) local.estoque = base.estoque;
      if (base.config) local.config = base.config;
    }

    return base;
  }

  function temAlteracoesLocaisNaoNaNuvem(dbLocal, dbRemoto) {
    if (!dbLocal || typeof dbLocal !== 'object') return false;
    if (!dbRemoto || typeof dbRemoto !== 'object') return true;
    const excluidosRem = new Set([
      ...(Array.isArray(dbRemoto.registrosExcluidosIds) ? dbRemoto.registrosExcluidosIds : []),
      ...(Array.isArray(dbRemoto.produtosExcluidosIds) ? dbRemoto.produtosExcluidosIds : [])
    ].map(x => String(x)));
    const colecoes = ['pedidos', 'ordensServico', 'clientes', 'produtosBase', 'estoque', 'lancamentosFinanceiros', 'despesasFixas'];
    for (const col of colecoes) {
      const locList = Array.isArray(dbLocal[col]) ? dbLocal[col] : [];
      const remList = Array.isArray(dbRemoto[col]) ? dbRemoto[col] : [];
      if (locList.length === 0) continue;
      const mapaRem = new Map();
      remList.forEach(r => {
        if (!r || typeof r !== 'object') return;
        const ts = Number(r.ultimaModificacaoMs || r.updatedAtMs || 0);
        if (r.id != null) mapaRem.set(String(r.id), ts);
        if (r.numero != null) mapaRem.set('num:' + r.numero, ts);
      });
      for (const item of locList) {
        if (!item || typeof item !== 'object') continue;
        const idStr = item.id != null ? String(item.id) : null;
        const numStr = item.numero != null ? ('num:' + item.numero) : null;
        if ((idStr && excluidosRem.has(idStr)) || (numStr && excluidosRem.has(numStr))) continue;
        const temNaNuvem = (idStr && mapaRem.has(idStr)) || (numStr && mapaRem.has(numStr));
        if (!temNaNuvem) return true;
        const tsRem = idStr && mapaRem.has(idStr) ? mapaRem.get(idStr) : mapaRem.get(numStr);
        const tsLoc = Number(item.ultimaModificacaoMs || item.updatedAtMs || 0);
        if (tsLoc > (tsRem + 500)) return true;
      }
    }
    return false;
  }

  function obterEstadoSyncNuvem() {
    return Object.assign({}, estadoSyncNuvem);
  }

  function ocultarBannerStatusNuvem() {
    const existing = document.getElementById('texfySyncErrorBanner');
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function renderizarBannerStatusNuvem() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!estadoSyncNuvem || estadoSyncNuvem.status === 'ok') {
      ocultarBannerStatusNuvem();
      return;
    }

    let banner = document.getElementById('texfySyncErrorBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'texfySyncErrorBanner';
      document.body.appendChild(banner);
    }

    const isAuth = estadoSyncNuvem.status === 'auth_expired';
    const is413 = estadoSyncNuvem.status === 'payload_too_large';
    banner.style.cssText = 'position:fixed;top:12px;right:16px;z-index:999999;max-width:440px;width:calc(100% - 32px);background:#fef2f2;border:1.5px solid #ef4444;border-radius:12px;padding:12px 14px;box-shadow:0 12px 30px rgba(185,28,28,0.22);color:#7f1d1d;font-family:Inter,system-ui,sans-serif;font-size:13px;line-height:1.45;';

    banner.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
        <div style="flex:1;">
          <div id="texfySyncBannerTitle" style="font-weight:800;font-size:13.5px;color:#991b1b;margin-bottom:4px;"></div>
          <div id="texfySyncBannerMsg" style="color:#7f1d1d;font-size:12.5px;"></div>
          <div style="display:flex;align-items:center;gap:8px;margin-top:10px;">
            <button type="button" id="btnTexfySyncBannerAction" style="background:#dc2626;color:#fff;border:none;border-radius:7px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;"></button>
            <button type="button" id="btnTexfySyncBannerClose" style="background:transparent;color:#991b1b;border:1px solid #fca5a5;border-radius:7px;padding:5px 10px;font-size:12px;font-weight:600;cursor:pointer;">Fechar</button>
          </div>
        </div>
      </div>
    `;

    const titleEl = banner.querySelector('#texfySyncBannerTitle');
    const msgEl = banner.querySelector('#texfySyncBannerMsg');
    const actBtn = banner.querySelector('#btnTexfySyncBannerAction');
    const closeBtn = banner.querySelector('#btnTexfySyncBannerClose');

    if (titleEl) {
      titleEl.textContent = isAuth
        ? 'Sessão expirada — sincronização pausada'
        : (is413 ? 'Limite de 4,5 MB excedido na nuvem (HTTP 413)' : 'Falha ao salvar na nuvem');
    }
    if (msgEl) {
      msgEl.textContent = estadoSyncNuvem.mensagem || 'Não foi possível enviar suas alterações para o servidor. Os dados continuam salvos neste navegador.';
    }
    if (actBtn) {
      actBtn.textContent = isAuth ? 'Fazer Login Agora' : 'Tentar Novamente';
      actBtn.onclick = () => {
        if (isAuth) {
          tratarSessaoExpiradaPreservandoDados(true);
        } else {
          tentarReenviarPendente();
        }
      };
    }
    if (closeBtn) {
      closeBtn.onclick = () => ocultarBannerStatusNuvem();
    }
  }

  function tratarSessaoExpiradaPreservandoDados(abrirTelaLogin) {
    const tenantId = obterTenantId();
    if (tenantId) marcarSyncPendente(tenantId, true);

    salvarTokenSessao(null);
    usuarioAutenticado = null;
    try {
      sessionStorage.removeItem(STORAGE_KEY_AUTH_USER);
      localStorage.removeItem('TEXFY_ERP_PERSISTENT_SESSION');
      localStorage.removeItem('TEXFY_ERP_USER_SESSION');
      localStorage.removeItem(STORAGE_KEY_AUTH_USER);
    } catch (e) {}

    estadoSyncNuvem = {
      status: 'auth_expired',
      codigoHttp: 401,
      mensagem: 'Sua sessão expirou (401). Seus dados locais foram preservados neste computador — faça login novamente para enviar as alterações para a nuvem.',
      timestamp: Date.now(),
      payloadBytes: 0
    };
    atualizarStatusNuvem();
    renderizarBannerStatusNuvem();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('texfy:sync-auth-expired', {
        detail: {
          abrirTelaLogin: Boolean(abrirTelaLogin),
          mensagem: estadoSyncNuvem.mensagem
        }
      }));
    }
  }

  function registrarFalhaSync(statusHttp, mensagem, dbAtual, payloadBytes = 0) {
    const tenantId = obterTenantId();
    if (dbAtual) {
      ultimoDbPendente = dbAtual;
    }
    if (tenantId) {
      marcarSyncPendente(tenantId, true);
    }
    estadoSyncNuvem = {
      status: statusHttp === 413 ? 'payload_too_large' : 'erro',
      codigoHttp: Number(statusHttp) || 0,
      mensagem: mensagem || 'Erro ao sincronizar dados com a nuvem.',
      timestamp: Date.now(),
      payloadBytes: Number(payloadBytes) || 0
    };
    atualizarStatusNuvem();
    renderizarBannerStatusNuvem();

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('texfy:sync-error', {
        detail: {
          status: estadoSyncNuvem.codigoHttp,
          mensagem: estadoSyncNuvem.mensagem,
          payloadBytes: estadoSyncNuvem.payloadBytes
        }
      }));
    }
  }

  async function tentarReenviarPendente() {
    const dbParaEnviar = ultimoDbPendente || (window.ERP && typeof window.ERP.obterDb === 'function' ? window.ERP.obterDb() : null);
    if (!dbParaEnviar) {
      return { sucesso: false, erro: 'Nenhum banco local disponível para reenvio.' };
    }
    return sincronizarImediatoComNuvem(dbParaEnviar);
  }

  async function executarPushGateway(dbAtual, contextoLog) {
    if (isSandboxIaAtivo()) {
      console.log('[SANDBOX IA] Sync bloqueado');
      atualizarStatusNuvem();
      return { sucesso: false, sandboxBloqueado: true, erro: 'Sync bloqueado no modo Sandbox IA (localhost:8081).' };
    }
    const tenantId = obterTenantId();
    const sessionToken = await garantirTokenSessao();
    if (!sessionToken) {
      if (isAmbienteLocalhost()) {
        console.warn('[ISOLAMENTO LOCAL] Gravação na nuvem bloqueada em localhost/127.0.0.1 sem gateway/sessão configurada.');
        atualizarStatusNuvem();
        return { sucesso: false, bloqueadoLocal: true, erro: 'Gravação direta na nuvem bloqueada em localhost.' };
      }
      tratarSessaoExpiradaPreservandoDados(false);
      return { sucesso: false, status: 401, erro: 'Sessão não autenticada.' };
    }

    let bodyStr = JSON.stringify({
      action: 'sync_tenant',
      sessionToken,
      empresa: obterEmpresaConfig(),
      db: dbAtual
    });
    let payloadBytes = calcularTamanhoBytesUtf8(bodyStr);
    let payloadMb = (payloadBytes / 1048576).toFixed(2);

    if (payloadBytes > LIMITE_PAYLOAD_VERCEL_BYTES && typeof window.ERP_COMPACTAR_NUVEM === 'function') {
      try {
        console.warn(`[SYNC] Payload de ${payloadMb} MB acima do limite; executando compactação automática...`);
        const dbOtimizado = await window.ERP_COMPACTAR_NUVEM(dbAtual);
        if (dbOtimizado && typeof dbOtimizado === 'object') {
          dbAtual = dbOtimizado;
          bodyStr = JSON.stringify({
            action: 'sync_tenant',
            sessionToken,
            empresa: obterEmpresaConfig(),
            db: dbAtual
          });
          payloadBytes = calcularTamanhoBytesUtf8(bodyStr);
          payloadMb = (payloadBytes / 1048576).toFixed(2);
          console.log(`[SYNC] Payload otimizado para ${payloadMb} MB.`);
        }
      } catch (eComp) {
        console.warn('[SYNC] Falha na compactação automática:', eComp);
      }
    }

    if (payloadBytes > ALERTA_PAYLOAD_BYTES) {
      console.warn(`[SYNC] Atenção: payload pesado (${payloadMb} MB).`);
    }
    if (payloadBytes > LIMITE_PAYLOAD_VERCEL_BYTES) {
      const msg413 = `O tamanho dos dados (${payloadMb} MB) ultrapassou o limite de 4,5 MB da nuvem. Compacte mockups antigos antes de reenviar.`;
      console.error('[SYNC]', msg413);
      registrarFalhaSync(413, msg413, dbAtual, payloadBytes);
      return { sucesso: false, status: 413, payloadBytes, erro: msg413 };
    }

    try {
      const resp = await fetch('/api/erp-security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Texfy-Token': sessionToken },
        body: bodyStr
      });
      if (resp && resp.status === 404 && isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi(contextoLog);
        return { sucesso: false, bloqueadoLocal: true, erro: 'Gravação na nuvem bloqueada em localhost (API 404).' };
      }
      if (resp && resp.status === 401) {
        tratarSessaoExpiradaPreservandoDados(false);
        return { sucesso: false, status: 401, payloadBytes, erro: 'Sessão não autenticada (401).' };
      }
      if (resp && resp.status === 413) {
        const msg413Resp = `A nuvem recusou o envio por excesso de tamanho (${payloadMb} MB / limite 4,5 MB).`;
        registrarFalhaSync(413, msg413Resp, dbAtual, payloadBytes);
        return { sucesso: false, status: 413, payloadBytes, erro: msg413Resp };
      }
      if (!resp || !resp.ok) {
        let msgErro = `Erro HTTP ${resp ? resp.status : 0} ao salvar na nuvem.`;
        try {
          const errJson = await resp.json();
          if (errJson && errJson.erro) msgErro = `${errJson.erro} (HTTP ${resp.status})`;
        } catch (eJson) {}
        console.error('[SYNC] Falha ao gravar na nuvem:', resp ? resp.status : 0, msgErro);
        registrarFalhaSync(resp ? resp.status : 0, msgErro, dbAtual, payloadBytes);
        return { sucesso: false, status: resp ? resp.status : 0, payloadBytes, erro: msgErro };
      }

      let resData = null;
      try {
        resData = await resp.json();
      } catch (eOkJson) {}

      if (!resData || resData.sucesso !== true) {
        const msgInesp = (resData && resData.erro) ? resData.erro : 'Resposta inesperada do servidor ao salvar.';
        registrarFalhaSync(resp.status, msgInesp, dbAtual, payloadBytes);
        return { sucesso: false, status: resp.status, payloadBytes, erro: msgInesp };
      }
      if (resData.sessionToken) {
        salvarTokenSessao(resData.sessionToken);
      }

      ultimaAtualizacaoRemota = Number(resData.ultima_atualizacao_ms) || Date.now();
      ultimoDbPendente = null;
      if (tenantId) marcarSyncPendente(tenantId, false);
      estadoSyncNuvem = { status: 'ok', codigoHttp: 200, mensagem: '', timestamp: Date.now(), payloadBytes };
      ocultarBannerStatusNuvem();
      atualizarStatusNuvem();
      return { sucesso: true, ultima_atualizacao_ms: ultimaAtualizacaoRemota, payloadBytes };
    } catch (eSync) {
      if (isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi(contextoLog);
        return { sucesso: false, bloqueadoLocal: true, erro: 'Gravação na nuvem bloqueada em localhost (API offline).' };
      }
      console.error(`[SYNC] Exceção de rede (${contextoLog}):`, eSync);
      registrarFalhaSync(0, 'Sem resposta da nuvem (erro de rede). Suas alterações ficaram salvas neste navegador para reenvio.', dbAtual, payloadBytes);
      return { sucesso: false, status: 0, payloadBytes, erro: eSync.message || 'Erro de rede' };
    }
  }

  // --- SINCRONIZAÇÃO EM NUVEM IMEDIATA (SEM DEBOUNCE - USADA EM CADASTROS CRÍTICOS / LOGOUT) ---
  async function sincronizarImediatoComNuvem(dbAtual) {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    if (isSandboxIaAtivo()) {
      console.log('[SANDBOX IA] Sync bloqueado');
      atualizarStatusNuvem();
      return { sucesso: false, sandboxBloqueado: true };
    }
    if (isModoDemo()) {
      atualizarStatusNuvem();
      return { sucesso: true };
    }
    const tenantId = obterTenantId();
    if (!tenantId) {
      atualizarStatusNuvem();
      return { sucesso: false, erro: 'Sem tenant autenticado' };
    }
    if (!dbAtual || !Array.isArray(dbAtual.pedidos)) {
      console.warn('[BLINDAGEM] Sincronização imediata ignorada: estrutura de banco inválida.');
      atualizarStatusNuvem();
      return { sucesso: false, erro: 'Estrutura inválida' };
    }
    const provedor = obterProvedorAtivo();
    if (provedor === 'local' || !navigator.onLine) {
      if (!navigator.onLine) {
        ultimoDbPendente = dbAtual;
        marcarSyncPendente(tenantId, true);
      }
      atualizarStatusNuvem();
      return { sucesso: true, offlinePendente: !navigator.onLine };
    }
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) {
      registrarBloqueioLocalSemApi('Sincronização imediata');
      return { sucesso: false, bloqueadoLocal: true, erro: 'Gravação na nuvem bloqueada em localhost sem API configurada.' };
    }

    definirTextoStatusNuvem('🔄 Gravando na nuvem...', '#dbeafe', '#1d4ed8');
    syncEmVoo++;
    try {
      const resultadoPush = await executarPushGateway(dbAtual, 'Sincronização imediata');
      if (resultadoPush.sucesso || resultadoPush.bloqueadoLocal || resultadoPush.status === 401 || resultadoPush.status === 413 || resultadoPush.status >= 400 || resultadoPush.status === 0) {
        return resultadoPush;
      }

      if (provedor === 'firebase' && firestoreDb) {
        try {
          const agora = Date.now();
          const docRef = firestoreDb.collection('empresas_erp').doc(tenantId);
          await docRef.set({
            db: dbAtual,
            empresa: obterEmpresaConfig(),
            ultimaAtualizacaoMs: agora,
            versaoErp: "8.4.0",
            dispositivo: navigator.userAgent.substring(0, 40)
          }, { merge: true });
          ultimaAtualizacaoRemota = agora;
          atualizarStatusNuvem();
          return { sucesso: true };
        } catch (e) {
          console.warn('Exceção ao sincronizar Firebase imediato:', e);
          registrarFalhaSync(0, e.message, dbAtual);
          return { sucesso: false, erro: e.message };
        }
      }

      return resultadoPush;
    } finally {
      syncEmVoo = Math.max(0, syncEmVoo - 1);
    }
  }

  // --- SINCRONIZAÇÃO EM NUVEM (DEBOUNCE 1.2s COM GUARDA ANTI-PERDA DE DADOS) ---
  function sincronizarComNuvem(dbAtual) {
    if (isSandboxIaAtivo()) {
      console.log('[SANDBOX IA] Sync bloqueado');
      atualizarStatusNuvem();
      return;
    }
    if (isModoDemo()) {
      atualizarStatusNuvem();
      return;
    }
    const tenantId = obterTenantId();
    if (!tenantId) {
      atualizarStatusNuvem();
      return;
    }
    if (!dbAtual || !Array.isArray(dbAtual.pedidos)) {
      console.warn('[BLINDAGEM] Sincronização agendada ignorada: estrutura de banco inválida.');
      atualizarStatusNuvem();
      return;
    }
    const provedor = obterProvedorAtivo();
    if (provedor === 'local' || !navigator.onLine) {
      if (!navigator.onLine) {
        ultimoDbPendente = dbAtual;
        marcarSyncPendente(tenantId, true);
      }
      atualizarStatusNuvem();
      return;
    }
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) {
      registrarBloqueioLocalSemApi('Sincronização automática');
      return;
    }

    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);

    definirTextoStatusNuvem('🔄 Sincronizando...', '#dbeafe', '#1d4ed8');

    syncDebounceTimer = setTimeout(async () => {
      syncDebounceTimer = null;
      const tenantAtual = obterTenantId();
      if (!tenantAtual) return;
      syncEmVoo++;
      try {
        const resPush = await executarPushGateway(dbAtual, 'Sincronização automática');
        if (resPush.sucesso || resPush.bloqueadoLocal || resPush.status === 401 || resPush.status === 413 || resPush.status >= 400 || resPush.status === 0) {
          return;
        }

        if (provedor === 'firebase' && firestoreDb) {
          try {
            const agora = Date.now();
            const docRef = firestoreDb.collection('empresas_erp').doc(tenantAtual);
            await docRef.set({
              db: dbAtual,
              empresa: obterEmpresaConfig(),
              ultimaAtualizacaoMs: agora,
              versaoErp: "8.4.0",
              dispositivo: navigator.userAgent.substring(0, 40)
            }, { merge: true });
            ultimaAtualizacaoRemota = agora;
            atualizarStatusNuvem();
          } catch (e) {
            console.warn('Exceção ao sincronizar Firebase:', e);
            registrarFalhaSync(0, e.message, dbAtual);
          }
        }
      } finally {
        syncEmVoo = Math.max(0, syncEmVoo - 1);
      }
    }, 1200);
  }

  async function verificarVersaoRemotaEPuxar(forcar = false) {
    if (isModoDemo() || !navigator.onLine || checkVersionEmAndamento) return false;
    if (syncDebounceTimer !== null || syncEmVoo > 0) return false;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return false;
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) return false;
    const tenantId = obterTenantId();
    if (!tenantId) return false;
    const agora = Date.now();
    if (!forcar && (agora - ultimoCheckVersionMs) < 3000) return false;
    const sTok = obterTokenSessao();
    if (!sTok) return false;

    checkVersionEmAndamento = true;
    ultimoCheckVersionMs = agora;
    try {
      const verResp = await fetch('/api/erp-security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Texfy-Token': sTok },
        body: JSON.stringify({ action: 'check_version', sessionToken: sTok })
      });
      if (verResp && verResp.status === 404 && isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi('Verificação de versão');
        return false;
      }
      if (verResp && verResp.status === 401) {
        tratarSessaoExpiradaPreservandoDados(false);
        return false;
      }
      if (!verResp || !verResp.ok) return false;
      const verData = await verResp.json();
      if (verData && verData.sessionToken) {
        salvarTokenSessao(verData.sessionToken);
      }
      if (!verData || !verData.sucesso || !verData.found) return false;
      const tsRemoto = Number(verData.ultima_atualizacao_ms) || 0;
      if (tsRemoto > (ultimaAtualizacaoRemota + 500)) {
        if (syncDebounceTimer !== null || syncEmVoo > 0) return false;
        const tokAtual = obterTokenSessao() || sTok;
        const loadResp = await fetch('/api/erp-security', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Texfy-Token': tokAtual },
          body: JSON.stringify({ action: 'load_tenant', sessionToken: tokAtual })
        });
        if (loadResp && loadResp.status === 401) {
          tratarSessaoExpiradaPreservandoDados(false);
          return false;
        }
        if (loadResp && loadResp.ok) {
          const loadData = await loadResp.json();
          if (loadData && loadData.sessionToken) {
            salvarTokenSessao(loadData.sessionToken);
          }
          if (syncDebounceTimer !== null || syncEmVoo > 0) return false;
          if (loadData && loadData.sucesso && loadData.found && loadData.db) {
            ultimaAtualizacaoRemota = Number(loadData.ultima_atualizacao_ms) || tsRemoto || Date.now();
            if (typeof realtimeCallbackRegistrado === 'function') {
              realtimeCallbackRegistrado(loadData.db, { emSegundoPlano: temModalOuEdicaoAtiva() });
            }
            definirTextoStatusNuvem('Nuvem Sincronizada', '#ecfdf5', '#047857');
            setTimeout(atualizarStatusNuvem, 2000);
            return true;
          }
        }
      }
    } catch (eChk) {
      if (isAmbienteLocalhost()) {
        registrarBloqueioLocalSemApi('Verificação de versão');
      }
    } finally {
      checkVersionEmAndamento = false;
    }
    return false;
  }

  function temModalOuEdicaoAtiva() {
    if (typeof document === 'undefined') return false;
    if (document.querySelector('.modal-overlay.active, #modalContainer .modal-overlay')) return true;
    const ativo = document.activeElement;
    if (ativo && ativo !== document.body && ativo !== document.documentElement) {
      const tag = (ativo.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ativo.isContentEditable) {
        return true;
      }
    }
    return false;
  }

  // --- ESCUTA EM TEMPO REAL ---
  function iniciarEscutaRealtime(onAtualizacaoRemota) {
    if (isModoDemo()) {
      return;
    }
    const tenantId = obterTenantId();
    if (!tenantId) {
      // Bloqueio rigoroso: não inicia escuta nem carrega dados sem usuário logado
      return;
    }
    if (isAmbienteLocalhost() && gatewayApiIndisponivelLocal) {
      registrarBloqueioLocalSemApi('Escuta em tempo real');
      return;
    }

    realtimeCallbackRegistrado = onAtualizacaoRemota;

    // Polling leve de versão a cada 25 segundos enquanto a aba estiver visível
    if (pollVersionInterval) clearInterval(pollVersionInterval);
    pollVersionInterval = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        verificarVersaoRemotaEPuxar(false);
      }
    }, 25000);

    // Re-verificação imediata ao focar a janela ou voltar para a aba
    if (!listenersVisibilidadeRegistrados && typeof window !== 'undefined' && typeof document !== 'undefined') {
      listenersVisibilidadeRegistrados = true;
      window.addEventListener('focus', () => verificarVersaoRemotaEPuxar(false));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          verificarVersaoRemotaEPuxar(false);
        }
      });
    }

    // Carga inicial segura exclusiva via Gateway /api/erp-security
    const sTok = obterTokenSessao();
    if (sTok && navigator.onLine) {
      fetch('/api/erp-security', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Texfy-Token': sTok },
        body: JSON.stringify({ action: 'load_tenant', sessionToken: sTok })
      }).then(async (r) => {
        if (r && r.status === 404 && isAmbienteLocalhost()) {
          registrarBloqueioLocalSemApi('Carga inicial');
          return null;
        }
        if (r && r.status === 401) {
          tratarSessaoExpiradaPreservandoDados(false);
          return null;
        }
        if (!r || !r.ok) return null;
        return r.json();
      }).then(resData => {
        if (resData && resData.sessionToken) {
          salvarTokenSessao(resData.sessionToken);
        }
        if (resData && resData.sucesso && resData.found && resData.db) {
          if (resData.ultima_atualizacao_ms > (ultimaAtualizacaoRemota + 500)) {
            ultimaAtualizacaoRemota = resData.ultima_atualizacao_ms;
            if (typeof onAtualizacaoRemota === 'function') {
              onAtualizacaoRemota(resData.db, { emSegundoPlano: temModalOuEdicaoAtiva() });
            }
          }
        }
      }).catch(() => {
        if (isAmbienteLocalhost()) {
          registrarBloqueioLocalSemApi('Carga inicial');
        }
      });
    }

    const provedor = obterProvedorAtivo();

    if (provedor === 'supabase' && supabaseClient && !isAmbienteLocalhost()) {
      if (supabaseChannel) {
        supabaseChannel.unsubscribe();
      }

      try {
        // Subscrição Realtime via WebSocket do Supabase (somente se configurado fora de localhost)
        supabaseChannel = supabaseClient
          .channel('realtime_erp_' + tenantId)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'erp_tenants',
              filter: `tenant_id=eq.${tenantId}`
            },
            (payload) => {
              const reg = payload.new;
              if (reg && reg.db && reg.ultima_atualizacao_ms && reg.ultima_atualizacao_ms > (ultimaAtualizacaoRemota + 500)) {
                ultimaAtualizacaoRemota = reg.ultima_atualizacao_ms;
                if (typeof onAtualizacaoRemota === 'function') {
                  onAtualizacaoRemota(reg.db, { emSegundoPlano: temModalOuEdicaoAtiva() });
                }
                definirTextoStatusNuvem('Nuvem Sincronizada', '#ecfdf5', '#047857');
                setTimeout(atualizarStatusNuvem, 2000);
              }
            }
          )
          .subscribe();
      } catch (e) {
        console.warn('Falha ao abrir realtime Supabase:', e);
      }
    } else if (provedor === 'firebase' && firestoreDb && !isAmbienteLocalhost()) {
      if (unsubscribeRealtimeFirebase) unsubscribeRealtimeFirebase();

      try {
        const docRef = firestoreDb.collection('empresas_erp').doc(tenantId);
        unsubscribeRealtimeFirebase = docRef.onSnapshot(doc => {
          if (!doc.exists) return;
          const data = doc.data();
          if (data && data.db && data.ultimaAtualizacaoMs && data.ultimaAtualizacaoMs > (ultimaAtualizacaoRemota + 500)) {
            ultimaAtualizacaoRemota = data.ultimaAtualizacaoMs;
            if (typeof onAtualizacaoRemota === 'function') {
              onAtualizacaoRemota(data.db, { emSegundoPlano: temModalOuEdicaoAtiva() });
            }
          }
        }, err => {
          console.warn('Aviso no listener Firestore:', err);
        });
      } catch (e) {
        console.warn('Falha ao abrir realtime Firestore:', e);
      }
    }
  }

  function definirTextoStatusNuvem(texto, bg, cor) {
    const badge = document.getElementById('cloudStatusBadge');
    const txt = document.getElementById('cloudStatusText');
    if (!badge || !txt) return;
    badge.style.background = bg;
    badge.style.color = cor;
    badge.style.borderColor = cor;
    txt.textContent = texto;
  }

  // --- STATUS DA BARRA SUPERIOR (DISCRETO & WHITE-LABEL CORPORATIVO) ---
  function atualizarStatusNuvem() {
    const badge = document.getElementById('cloudStatusBadge');
    const txt = document.getElementById('cloudStatusText');
    if (!badge || !txt) return;

    if (isModoDemo()) {
      badge.style.background = '#eff6ff';
      badge.style.color = '#1d4ed8';
      badge.style.borderColor = '#bfdbfe';
      const dot = badge.querySelector('span:first-child');
      if (dot) dot.style.background = '#3b82f6';
      txt.textContent = '🏭 Showroom Ativo';
      badge.title = 'Ambiente de demonstração interativo da fábrica Texfy com todas as funções ativas.';
      return;
    }

    if (!navigator.onLine) {
      badge.style.background = '#fffbeb';
      badge.style.color = '#b45309';
      badge.style.borderColor = '#fde68a';
      const dot = badge.querySelector('span:first-child');
      if (dot) dot.style.background = '#f59e0b';
      txt.textContent = 'Modo Offline';
      badge.title = 'Sem conexão com a internet. Gravando dados com segurança no dispositivo.';
      return;
    }

    if (estadoSyncNuvem && estadoSyncNuvem.status && estadoSyncNuvem.status !== 'ok') {
      badge.style.background = '#fef2f2';
      badge.style.color = '#b91c1c';
      badge.style.borderColor = '#fca5a5';
      const dot = badge.querySelector('span:first-child');
      if (dot) dot.style.background = '#dc2626';
      if (estadoSyncNuvem.status === 'auth_expired') {
        txt.textContent = 'Sessão Expirada';
      } else if (estadoSyncNuvem.status === 'payload_too_large') {
        txt.textContent = 'Limite 4,5MB Excedido';
      } else {
        txt.textContent = 'Erro na Nuvem';
      }
      badge.title = estadoSyncNuvem.mensagem || 'Falha na sincronização com a nuvem. Clique para verificar.';
      return;
    }

    if (isNuvemAtiva()) {
      badge.style.background = '#ecfdf5';
      badge.style.color = '#047857';
      badge.style.borderColor = '#a7f3d0';
      const dot = badge.querySelector('span:first-child');
      if (dot) dot.style.background = '#10b981';
      txt.textContent = 'Nuvem Ativa';
      badge.title = 'Sistema conectado à nuvem em tempo real com backup contínuo.';
    } else {
      badge.style.background = '#f8fafc';
      badge.style.color = '#475569';
      badge.style.borderColor = '#cbd5e1';
      const dot = badge.querySelector('span:first-child');
      if (dot) dot.style.background = '#64748b';
      txt.textContent = 'Modo Seguro';
      badge.title = 'Armazenamento local seguro ativo.';
    }
  }

  window.addEventListener('online', () => {
    inicializarSupabase();
    inicializarFirebase();
    atualizarStatusNuvem();
    const tid = obterTenantId();
    if (tid && temSyncPendente(tid)) {
      tentarReenviarPendente();
    } else {
      verificarVersaoRemotaEPuxar(true);
    }
  });
  window.addEventListener('offline', atualizarStatusNuvem);

  // --- MODAL DE CONFIGURAÇÃO DA NUVEM (SUPABASE / FIREBASE) ---
  function abrirModalConfigNuvem() {
    const supabaseCfg = obterSupabaseConfig() || {};
    const firebaseCfg = obterFirebaseConfig() || {};
    const provedorAtivo = obterProvedorAtivo();
    const isAtivo = isNuvemAtiva();
    const tenantId = obterTenantId();

    const modalContainer = document.getElementById('modalContainer');
    if (!modalContainer) return;

    const overlay = document.createElement('div');
    overlay.className = 'modal-layer';
    overlay.innerHTML = `
      <div class="modal-overlay active">
        <div class="modal-box" style="max-width: 680px;">
          <div class="modal-header">
            <div>
              <div class="modal-title">Configurar Banco de Dados na Nuvem</div>
              <div style="font-size: 11.5px; color: var(--text-gray-500); margin-top: 2px;">
                Sincronize pedidos e estoque em tempo real entre celular, tablet e computador
              </div>
            </div>
            <button class="modal-close" id="btnFecharModalNuvem">&times;</button>
          </div>

          <div class="modal-body" style="padding: 20px;">
            <!-- Status Card -->
            <div style="background: ${isAtivo ? '#ecfdf5' : '#f0f9ff'}; border: 1.5px solid ${isAtivo ? '#a7f3d0' : '#bae6fd'}; border-radius: 6px; padding: 12px; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between;">
              <div>
                <strong style="color: ${isAtivo ? '#047857' : '#0369a1'}; font-size: 13px;">
                  ${isAtivo 
                    ? `🟢 Conectado via ${provedorAtivo === 'supabase' ? 'Supabase (PostgreSQL)' : 'Firebase Firestore'}` 
                    : '🔵 Modo Local Offline-First Ativo (Zero Risco)'}
                </strong>
                <div style="font-size: 11.5px; color: ${isAtivo ? '#065f46' : '#0c4a6e'}; margin-top: 2px;">
                  ${isAtivo 
                    ? `Fábrica: <strong>${tenantId}</strong> • Atualização instantânea multi-telas ativada.`
                    : 'Conecte seu banco de dados na nuvem para compartilhar dados com seus vendedores.'}
                </div>
              </div>
              <span class="status-pill ${isAtivo ? 'status-green' : 'status-blue'}" style="font-size: 10px; font-weight: 800;">
                ${isAtivo ? 'SINCRONIZADO' : 'PRONTO'}
              </span>
            </div>

            <!-- Abas de Seleção de Provedor -->
            <div style="display: flex; gap: 8px; margin-bottom: 16px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
              <button type="button" id="tabSupabase" class="btn btn-sm ${provedorAtivo === 'supabase' || provedorAtivo === 'local' ? 'btn-primary' : 'btn-secondary'}" style="display: flex; align-items: center; gap: 6px;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
                Supabase (PostgreSQL - Recomendado)
              </button>
              <button type="button" id="tabFirebase" class="btn btn-sm ${provedorAtivo === 'firebase' ? 'btn-primary' : 'btn-secondary'}" style="display: flex; align-items: center; gap: 6px;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L3 19h18L12 2z"/></svg>
                Firebase (Firestore)
              </button>
            </div>

            <!-- PAINEL SUPABASE -->
            <div id="painelSupabase" style="display: ${provedorAtivo === 'firebase' ? 'none' : 'block'};">
              <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; margin-bottom: 14px; font-size: 11.5px; color: #334155; line-height: 1.5;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                  <strong style="color: #0f172a; font-size: 12px;">Passo 1: Criar tabela no Supabase</strong>
                  <a href="https://supabase.com/dashboard" target="_blank" style="color: #0284c7; text-decoration: underline; font-weight: 600;">Abrir Supabase Dashboard &rarr;</a>
                </div>
                Crie um projeto grátis no Supabase, abra o <strong>SQL Editor</strong> e rode o script oficial com 1 clique:
                <div style="margin-top: 8px;">
                  <button type="button" id="btnCopiarSqlSupabase" class="btn btn-secondary btn-sm" style="font-size: 11px;">
                    📋 Copiar Script SQL do Supabase
                  </button>
                  <span id="msgSqlCopiado" style="display: none; margin-left: 8px; color: #16a34a; font-weight: 700; font-size: 11px;">✓ SQL Copiado para a Área de Transferência!</span>
                </div>
              </div>

              <div class="form-group" style="margin-bottom: 12px;">
                <label class="form-label" style="font-size: 11.5px;">Project URL (URL do Projeto Supabase):</label>
                <input type="text" id="txtSupabaseUrl" class="form-input" style="font-family: var(--font-mono); font-size: 12px;" placeholder="https://xxxxxxxxxxxxxxxxxxxx.supabase.co" value="${supabaseCfg.url || ''}">
              </div>

              <div class="form-group" style="margin-bottom: 14px;">
                <label class="form-label" style="font-size: 11.5px;">API Key (chave anon / public):</label>
                <input type="password" id="txtSupabaseKey" class="form-input" style="font-family: var(--font-mono); font-size: 12px;" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." value="${supabaseCfg.anonKey || ''}">
              </div>
            </div>

            <!-- PAINEL FIREBASE -->
            <div id="painelFirebase" style="display: ${provedorAtivo === 'firebase' ? 'block' : 'none'};">
              <div class="form-group" style="margin-bottom: 14px;">
                <label class="form-label" style="display: flex; justify-content: space-between; align-items: center;">
                  <span>Cole aqui o objeto de configuração do Firebase (firebaseConfig):</span>
                  <a href="https://console.firebase.google.com/" target="_blank" style="font-size: 11px; color: #0284c7; text-decoration: underline;">Console Firebase &rarr;</a>
                </label>
                <textarea id="txtFirebaseConfig" class="form-input" style="height: 120px; font-family: var(--font-mono); font-size: 11px; line-height: 1.4;" placeholder='{\n  "apiKey": "AIzaSy...",\n  "projectId": "seuerp"\n}'>${firebaseCfg && firebaseCfg.apiKey ? JSON.stringify(firebaseCfg, null, 2) : ''}</textarea>
              </div>
            </div>

            <!-- Vantagens -->
            <div style="background: #f1f5f9; border-radius: 6px; padding: 10px 12px; font-size: 11px; color: #475569; line-height: 1.4;">
              💡 <strong>Segurança Total:</strong> Toda gravação é offline-first. Se a internet cair no meio da confecção, tudo continua funcionando no computador e sincroniza automaticamente assim que a conexão retornar.
            </div>
          </div>

          <div class="modal-footer" style="display: flex; justify-content: space-between; align-items: center;">
            <div>
              ${isAtivo ? `
                <button type="button" class="btn btn-secondary btn-sm" id="btnDesconectarNuvem" style="color: #dc2626; border-color: #fca5a5;">
                  Desconectar Nuvem
                </button>
              ` : ''}
            </div>
            <div style="display: flex; gap: 8px;">
              <button type="button" class="btn btn-secondary" id="btnCancelarNuvem">Cancelar</button>
              <button type="button" class="btn btn-primary" id="btnSalvarConectarNuvem">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
                Salvar & Conectar Nuvem
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    modalContainer.appendChild(overlay);

    const fechar = () => {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    };

    overlay.querySelector('#btnFecharModalNuvem')?.addEventListener('click', fechar);
    overlay.querySelector('#btnCancelarNuvem')?.addEventListener('click', fechar);

    // Troca de Abas
    const tabSupabase = overlay.querySelector('#tabSupabase');
    const tabFirebase = overlay.querySelector('#tabFirebase');
    const painelSupabase = overlay.querySelector('#painelSupabase');
    const painelFirebase = overlay.querySelector('#painelFirebase');

    let abaAtual = (provedorAtivo === 'firebase') ? 'firebase' : 'supabase';

    tabSupabase?.addEventListener('click', () => {
      abaAtual = 'supabase';
      tabSupabase.className = 'btn btn-sm btn-primary';
      tabFirebase.className = 'btn btn-sm btn-secondary';
      painelSupabase.style.display = 'block';
      painelFirebase.style.display = 'none';
    });

    tabFirebase?.addEventListener('click', () => {
      abaAtual = 'firebase';
      tabFirebase.className = 'btn btn-sm btn-primary';
      tabSupabase.className = 'btn btn-sm btn-secondary';
      painelFirebase.style.display = 'block';
      painelSupabase.style.display = 'none';
    });

    // Copiar Script SQL do Supabase
    overlay.querySelector('#btnCopiarSqlSupabase')?.addEventListener('click', () => {
      const sql = obterSqlCriacaoTabelasSupabase();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(sql).then(() => {
          const msg = overlay.querySelector('#msgSqlCopiado');
          if (msg) {
            msg.style.display = 'inline';
            setTimeout(() => { msg.style.display = 'none'; }, 4000);
          }
        });
      } else {
        prompt('Copie o script SQL abaixo e cole no SQL Editor do Supabase:', sql);
      }
    });

    // Desconectar Nuvem
    overlay.querySelector('#btnDesconectarNuvem')?.addEventListener('click', () => {
      if (confirm('Deseja desconectar da nuvem? O sistema voltará a salvar apenas no computador atual.')) {
        salvarSupabaseConfig(null);
        salvarFirebaseConfig(null);
        localStorage.setItem(STORAGE_KEY_PROVEDOR, 'local');
        fechar();
        alert('Nuvem desconectada com sucesso. Modo Local Seguro ativo.');
      }
    });

    // Salvar e Conectar
    overlay.querySelector('#btnSalvarConectarNuvem')?.addEventListener('click', () => {
      if (abaAtual === 'supabase') {
        const url = overlay.querySelector('#txtSupabaseUrl')?.value.trim();
        const anonKey = overlay.querySelector('#txtSupabaseKey')?.value.trim();

        if (!url || !anonKey) {
          alert('Por favor, informe a URL do projeto Supabase e a API Key (anon).');
          return;
        }

        if (!url.startsWith('http')) {
          alert('A URL do Supabase deve começar com https://');
          return;
        }

        const ok = salvarSupabaseConfig({ url, anonKey });
        if (ok) {
          fechar();
          alert('Conexão com o Supabase estabelecida com sucesso! O sistema agora utiliza PostgreSQL com sincronização em tempo real.');
        } else {
          alert('Não foi possível conectar ao Supabase. Verifique se o script SQL foi executado e se as chaves estão corretas.');
        }
      } else {
        const raw = overlay.querySelector('#txtFirebaseConfig')?.value.trim();
        if (!raw) {
          alert('Por favor, cole as credenciais do Firebase.');
          return;
        }

        try {
          let configObj = null;
          if (raw.startsWith('{') && raw.endsWith('}')) {
            configObj = JSON.parse(raw);
          } else {
            const cleanStr = raw.replace(/const\s+firebaseConfig\s*=\s*/, '').replace(/;\s*$/, '');
            configObj = Function('"use strict"; return (' + cleanStr + ')')();
          }

          if (!configObj || !configObj.apiKey || !configObj.projectId) {
            throw new Error('As chaves apiKey e projectId são obrigatórias.');
          }

          const ok = salvarFirebaseConfig(configObj);
          if (ok) {
            fechar();
            alert('Conexão com o Firebase estabelecida com sucesso!');
          } else {
            alert('Não foi possível conectar ao Firebase.');
          }
        } catch (err) {
          alert('Erro ao interpretar configuração do Firebase: ' + err.message);
        }
      }
    });
  }

  // Inicialização Automática da Nuvem no Boot
  document.addEventListener('DOMContentLoaded', () => {
    inicializarSupabase();
    inicializarFirebase();
    atualizarStatusNuvem();
  });

  // Exposição Global do Módulo
  // =========================================================================
  // ATALHOS PERSONALIZADOS DE DETALHES DE CONFECÇÃO (MULTI-TENANT POR empresa_id)
  // =========================================================================
  function obterEmpresaIdAtalhos() {
    const emp = obterEmpresaConfig();
    return obterTenantId() || (emp && (emp.tenantId || emp.id)) || 'local_default';
  }

  function obterChaveStorageAtalhos(empresaId) {
    return `TEXFY_ATALHOS_CONFECCAO_${empresaId || obterEmpresaIdAtalhos()}`;
  }

  function obterAtalhosConfeccaoLocal() {
    const empresaId = obterEmpresaIdAtalhos();
    try {
      const raw = localStorage.getItem(obterChaveStorageAtalhos(empresaId));
      if (raw) {
        const lista = JSON.parse(raw);
        if (Array.isArray(lista)) {
          return lista.filter(a => a && a.nome && a.texto && (!a.empresa_id || a.empresa_id === empresaId));
        }
      }
    } catch (e) {
      console.warn('Erro ao ler atalhos locais:', e);
    }
    return [];
  }

  function salvarAtalhosConfeccaoLocal(lista, empresaId) {
    const empId = empresaId || obterEmpresaIdAtalhos();
    try {
      const filtrada = (Array.isArray(lista) ? lista : []).map(a => ({
        id: a.id || ('atalho-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7)),
        empresa_id: empId,
        nome: String(a.nome || '').trim(),
        texto: String(a.texto || '').trim(),
        criado_em: a.criado_em || new Date().toISOString()
      })).filter(a => a.nome && a.texto);
      localStorage.setItem(obterChaveStorageAtalhos(empId), JSON.stringify(filtrada));
      return filtrada;
    } catch (e) {
      console.warn('Erro ao salvar atalhos locais:', e);
      return [];
    }
  }

  async function carregarAtalhosConfeccao() {
    const empresaId = obterEmpresaIdAtalhos();
    const locais = obterAtalhosConfeccaoLocal();
    if (isModoDemo() || !supabaseClient || !empresaId || empresaId === 'local_default') {
      return locais;
    }
    try {
      const { data, error } = await supabaseClient
        .from('erp_atalhos_confeccao')
        .select('id, empresa_id, nome, texto, criado_em')
        .eq('empresa_id', empresaId)
        .order('criado_em', { ascending: true });
      if (!error && Array.isArray(data)) {
        return salvarAtalhosConfeccaoLocal(data, empresaId);
      }
    } catch (e) {
      console.warn('Fallback local para atalhos de confecção:', e);
    }
    return locais;
  }

  async function salvarAtalhoConfeccao(nome, texto) {
    const empresaId = obterEmpresaIdAtalhos();
    const nomeLimpo = String(nome || '').trim();
    const textoLimpo = String(texto || '').trim();
    if (!nomeLimpo || !textoLimpo) return null;

    let novoAtalho = {
      id: 'atalho-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      empresa_id: empresaId,
      nome: nomeLimpo,
      texto: textoLimpo,
      criado_em: new Date().toISOString()
    };

    if (isSandboxIaAtivo()) {
      console.log('[SANDBOX IA] Sync bloqueado');
    } else if (!isModoDemo() && supabaseClient && empresaId && empresaId !== 'local_default') {
      try {
        const { data, error } = await supabaseClient
          .from('erp_atalhos_confeccao')
          .insert([{ empresa_id: empresaId, nome: nomeLimpo, texto: textoLimpo }])
          .select('id, empresa_id, nome, texto, criado_em')
          .single();
        if (!error && data) {
          novoAtalho = data;
        }
      } catch (e) {
        console.warn('Erro ao salvar atalho no Supabase, mantendo local:', e);
      }
    }

    const atuais = obterAtalhosConfeccaoLocal();
    atuais.push(novoAtalho);
    salvarAtalhosConfeccaoLocal(atuais, empresaId);
    return novoAtalho;
  }

  async function excluirAtalhoConfeccao(atalhoId) {
    const empresaId = obterEmpresaIdAtalhos();
    if (!atalhoId) return false;

    const atuais = obterAtalhosConfeccaoLocal();
    const filtrados = atuais.filter(a => String(a.id) !== String(atalhoId));
    salvarAtalhosConfeccaoLocal(filtrados, empresaId);

    if (isSandboxIaAtivo()) {
      console.log('[SANDBOX IA] Sync bloqueado');
    } else if (!isModoDemo() && supabaseClient && empresaId && empresaId !== 'local_default') {
      try {
        await supabaseClient
          .from('erp_atalhos_confeccao')
          .delete()
          .eq('empresa_id', empresaId)
          .eq('id', atalhoId);
      } catch (e) {
        console.warn('Erro ao excluir atalho no Supabase:', e);
      }
    }
    return true;
  }

  window.ERP_CLOUD = {
    obterEmpresaConfig,
    salvarEmpresaConfig,
    obterPerfilAtivo,
    definirPerfilAtivo,
    atualizarVisuaisPerfil,
    atualizarElementosVisuaisEmpresa,
    exportarBackupJson,
    restaurarBackupJson,
    perfis: PERFIS_PERMISSOES,
    // Supabase
    obterSupabaseConfig,
    salvarSupabaseConfig,
    obterSqlCriacaoTabelasSupabase,
    // Firebase
    obterFirebaseConfig,
    salvarFirebaseConfig,
    // Autenticação & Multi-Tenancy Oficial
    validarSenhaForte,
    gerarHashSha256,
    obterTenantIdPorEmail,
    obterTenantId,
    obterUsuarioLogado,
    definirUsuarioLogado,
    atualizarVisuaisUsuarioLogado,
    fazerLogin,
    atualizarSenhaColaborador,
    cadastrarConfeccao,
    reenviarEmailConfirmacao,
    fazerLogout,
    carregarBancoTenant,
    // Estado Geral da Nuvem
    isSandboxIaAtivo,
    obterProvedorAtivo,
    isNuvemAtiva,
    obterEstadoSyncNuvem,
    marcarSyncPendente,
    temSyncPendente,
    tentarReenviarPendente,
    verificarVersaoRemotaEPuxar,
    sincronizarComNuvem,
    sincronizarImediatoComNuvem,
    iniciarEscutaRealtime,
    fundirBancosCompletos,
    fundirColecaoPorId,
    abrirModalConfigNuvem,
    atualizarStatusNuvem,
    // Atalhos personalizados de detalhes de confecção (multi-tenant)
    obterAtalhosConfeccaoLocal,
    carregarAtalhosConfeccao,
    salvarAtalhoConfeccao,
    excluirAtalhoConfeccao
  };
})();

