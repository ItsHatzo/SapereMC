// Aceita: TimerRegister:7200 | TimerRegister:2h | TimerRegister:7200:relativo
// Também funciona com chaves: {TimerRegister:30m:hora}
const TIMER_REGEX = /\{?TimerRegister\s*:\s*(\d+)([smhd](?![a-z]))?(?::(relativo|hora|completo))?\}?/gi;

const MULTIPLICADORES = { s: 1, m: 60, h: 3600, d: 86400 };
const LIMITE_SEGUNDOS = 315360000; // 10 anos

// Converte o número + unidade (padrão: segundos) em segundos
function paraSegundos(numero, unidade) {
    const base = parseInt(numero, 10);
    const multiplicador = MULTIPLICADORES[(unidade || 's').toLowerCase()];
    return Math.min(base * multiplicador, LIMITE_SEGUNDOS);
}

// Lê textos como "2h", "30m", "90s" ou "7200". Retorna segundos ou null se inválido.
function lerDuracao(texto) {
    const m = String(texto).trim().match(/^(\d+)\s*([smhd])?$/i);
    if (!m) return null;
    const segundos = paraSegundos(m[1], m[2]);
    return segundos > 0 ? segundos : null;
}

// Converte segundos em texto legível (ex: 5400 -> "1 hora e 30 minutos")
function formatarDuracao(totalSegundos) {
    if (totalSegundos <= 0) return '0 segundos';

    const unidades = [
        ['dia', 'dias', 86400],
        ['hora', 'horas', 3600],
        ['minuto', 'minutos', 60],
        ['segundo', 'segundos', 1]
    ];

    let restante = totalSegundos;
    const partes = [];
    for (const [singular, plural, valor] of unidades) {
        const quantidade = Math.floor(restante / valor);
        if (quantidade > 0) {
            partes.push(`${quantidade} ${quantidade === 1 ? singular : plural}`);
            restante -= quantidade * valor;
        }
    }

    if (partes.length === 1) return partes[0];
    return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

// Troca TimerRegister:N escrito direto no texto
function substituirTimers(texto, ctx) {
    const baseSegundos = Math.floor((ctx.baseTimestamp ?? Date.now()) / 1000);

    return texto.replace(TIMER_REGEX, (_, numero, unidade, modo) => {
        const intervalo = paraSegundos(numero, unidade);
        const alvo = baseSegundos + intervalo;

        switch ((modo || '').toLowerCase()) {
            case 'relativo': return `<t:${alvo}:R>`;
            case 'hora': return `<t:${alvo}:t>`;
            case 'completo': return `<t:${alvo}:F>`;
            default: return formatarDuracao(intervalo);
        }
    });
}

// Troca {timer}, {timer_relativo}... usando o timer salvo na configuração
function substituirVariaveisDoTimer(texto, ctx) {
    if (!ctx.timerSeconds) return texto;

    const baseSegundos = Math.floor((ctx.baseTimestamp ?? Date.now()) / 1000);
    const alvo = baseSegundos + ctx.timerSeconds;

    return texto
        .replaceAll('{timer_relativo}', `<t:${alvo}:R>`)
        .replaceAll('{timer_hora}', `<t:${alvo}:t>`)
        .replaceAll('{timer_completo}', `<t:${alvo}:F>`)
        .replaceAll('{timer_minutos}', String(Math.round(ctx.timerSeconds / 60)))
        .replaceAll('{timer_segundos}', String(ctx.timerSeconds))
        .replaceAll('{timer}', formatarDuracao(ctx.timerSeconds));
}

// Troca as variáveis ({data}, {hora}, {timer}...) pelos valores reais
function formatar(texto, ctx) {
    const agora = new Date();
    const data = agora.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const hora = agora.toLocaleTimeString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit'
    });

    const comVariaveis = texto
        .replaceAll('\\n', '\n')
        .replaceAll('{data}', data)
        .replaceAll('{hora}', hora)
        .replaceAll('{usuario}', `<@${ctx.user.id}>`)
        .replaceAll('{canal}', `<#${ctx.channel.id}>`)
        .replaceAll('{servidor}', ctx.guild.name);

    return substituirTimers(substituirVariaveisDoTimer(comVariaveis, ctx), ctx);
}

// Aplica as variáveis em qualquer texto dentro de um objeto/lista (usado no embed)
function aplicar(valor, ctx) {
    if (typeof valor === 'string') return formatar(valor, ctx);
    if (Array.isArray(valor)) return valor.map(item => aplicar(item, ctx));
    if (valor && typeof valor === 'object') {
        const resultado = {};
        for (const [chave, item] of Object.entries(valor)) {
            resultado[chave] = aplicar(item, ctx);
        }
        return resultado;
    }
    return valor;
}

// Monta o que o bot vai enviar a partir da configuração salva
function montarMensagem(config, ctxBase) {
    const ctx = { ...ctxBase, timerSeconds: config.timer_seconds };
    const payload = { allowedMentions: { parse: [] } };

    if (config.content) {
        payload.content = formatar(config.content, ctx);
    }

    if (config.embed_json) {
        const embed = aplicar(JSON.parse(config.embed_json), ctx);

        // Aceita cor em hexadecimal, ex: "#5865F2"
        if (typeof embed.color === 'string' && embed.color.startsWith('#')) {
            embed.color = parseInt(embed.color.slice(1), 16);
        }

        payload.embeds = [embed];
    }

    return payload;
}

// Descobre os intervalos (em segundos) de TimerRegister escritos no texto da configuração
function extrairTimers(config) {
    const texto = `${config.content ?? ''} ${config.embed_json ?? ''}`;
    const intervalos = [...texto.matchAll(TIMER_REGEX)].map(m => paraSegundos(m[1], m[2]));
    return [...new Set(intervalos)];
}

module.exports = { montarMensagem, extrairTimers, formatarDuracao, lerDuracao };