const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// Cria a pasta "data" (na raiz do projeto) se ela não existir
const dataDir = path.join(__dirname, '..', '..', 'data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir);
}

const db = new Database(path.join(dataDir, 'bot.sqlite'));
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');

// Tabela das mensagens automáticas (uma configuração por canal)
db.exec(`
    CREATE TABLE IF NOT EXISTS auto_messages (
        channel_id   TEXT PRIMARY KEY,
        guild_id     TEXT NOT NULL,
        trigger_text TEXT,
        content      TEXT,
        embed_json   TEXT,
        updated_at   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
`);

// Migração segura: só adiciona a coluna se ela ainda não existir
function adicionarColunaSeNaoExistir(tabela, coluna, definicao) {
    const colunas = db.prepare(`PRAGMA table_info(${tabela})`).all();
    if (!colunas.some(c => c.name === coluna)) {
        db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
    }
}
adicionarColunaSeNaoExistir('auto_messages', 'accept_bots', 'INTEGER NOT NULL DEFAULT 0');
adicionarColunaSeNaoExistir('auto_messages', 'source_bot_id', 'TEXT');
adicionarColunaSeNaoExistir('auto_messages', 'timer_seconds', 'INTEGER');

// Tabela dos temporizadores
db.exec(`
    CREATE TABLE IF NOT EXISTS timer_registers (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        channel_id       TEXT NOT NULL,
        guild_id         TEXT NOT NULL,
        message_id       TEXT NOT NULL,
        interval_seconds INTEGER NOT NULL,
        started_at       INTEGER NOT NULL,
        ends_at          INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_timer_channel ON timer_registers (channel_id, ends_at);
`);

// Limpa timers que venceram há mais de 7 dias
db.prepare('DELETE FROM timer_registers WHERE ends_at < ?')
    .run(Math.floor(Date.now() / 1000) - 7 * 24 * 3600);

// ---------- Mensagens automáticas ----------

// Salva (ou atualiza) a configuração de um canal
function setAutoMessage(config) {
    db.prepare(`
        INSERT INTO auto_messages
            (channel_id, guild_id, trigger_text, content, embed_json, accept_bots, source_bot_id, timer_seconds, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(channel_id) DO UPDATE SET
            guild_id      = excluded.guild_id,
            trigger_text  = excluded.trigger_text,
            content       = excluded.content,
            embed_json    = excluded.embed_json,
            accept_bots   = excluded.accept_bots,
            source_bot_id = excluded.source_bot_id,
            timer_seconds = excluded.timer_seconds,
            updated_at    = CURRENT_TIMESTAMP
    `).run(
        config.channel_id,
        config.guild_id,
        config.trigger_text ?? null,
        config.content ?? null,
        config.embed_json ?? null,
        config.accept_bots ? 1 : 0,
        config.source_bot_id ?? null,
        config.timer_seconds ?? null
    );
}

// Busca a configuração de um canal (undefined se não existir)
function getAutoMessage(channelId) {
    return db.prepare('SELECT * FROM auto_messages WHERE channel_id = ?').get(channelId);
}

// Remove a configuração de um canal. Retorna quantas linhas foram apagadas.
function deleteAutoMessage(channelId) {
    return db.prepare('DELETE FROM auto_messages WHERE channel_id = ?').run(channelId).changes;
}

// Lista as configurações de um servidor
function listAutoMessages(guildId) {
    return db.prepare('SELECT * FROM auto_messages WHERE guild_id = ?').all(guildId);
}

// Remove a configuração E os timers de um canal
const removeChannelCompletely = db.transaction(channelId => {
    const config = db.prepare('DELETE FROM auto_messages WHERE channel_id = ?').run(channelId).changes;
    const timers = db.prepare('DELETE FROM timer_registers WHERE channel_id = ?').run(channelId).changes;
    return { config, timers };
});

// ---------- Timers ----------

// Registra um timer. Os horários são em segundos (timestamp Unix).
function addTimer({ channel_id, guild_id, message_id, interval_seconds, started_at }) {
    db.prepare(`
        INSERT INTO timer_registers (channel_id, guild_id, message_id, interval_seconds, started_at, ends_at)
        VALUES (?, ?, ?, ?, ?, ?)
    `).run(channel_id, guild_id, message_id, interval_seconds, started_at, started_at + interval_seconds);
}

// Retorna o timer ativo (ainda não vencido) mais longo de um canal
function getActiveTimer(channelId) {
    const agora = Math.floor(Date.now() / 1000);
    return db.prepare(`
        SELECT * FROM timer_registers
        WHERE channel_id = ? AND ends_at > ?
        ORDER BY ends_at DESC
        LIMIT 1
    `).get(channelId, agora);
}


// ---------- Painéis de controle ----------
// As tabelas são criadas automaticamente; nenhuma tabela do sistema automsg é alterada.
db.exec(`
    CREATE TABLE IF NOT EXISTS control_panels (
        id                  TEXT PRIMARY KEY,
        guild_id            TEXT NOT NULL,
        name                TEXT NOT NULL,
        control_channel_id  TEXT NOT NULL,
        control_message_id  TEXT,
        target_channel_id   TEXT NOT NULL,
        target_message_id   TEXT,
        default_mode        TEXT NOT NULL DEFAULT 'edit',
        initial_content     TEXT,
        initial_embed_json  TEXT,
        panel_content       TEXT,
        panel_embed_json    TEXT,
        operator_role_id    TEXT,
        active              INTEGER NOT NULL DEFAULT 1,
        created_by          TEXT,
        created_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(guild_id, name)
    );

    CREATE TABLE IF NOT EXISTS control_panel_buttons (
        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
        panel_id            TEXT NOT NULL,
        button_key          TEXT NOT NULL,
        label               TEXT NOT NULL,
        style               TEXT NOT NULL DEFAULT 'primary',
        emoji               TEXT,
        action_mode         TEXT NOT NULL DEFAULT 'edit',
        content             TEXT,
        embed_json          TEXT,
        target_channel_id   TEXT,
        target_message_id   TEXT,
        required_role_id    TEXT,
        position            INTEGER NOT NULL DEFAULT 0,
        enabled             INTEGER NOT NULL DEFAULT 1,
        created_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(panel_id) REFERENCES control_panels(id) ON DELETE CASCADE,
        UNIQUE(panel_id, button_key)
    );

    CREATE INDEX IF NOT EXISTS idx_control_panels_guild
        ON control_panels(guild_id, name);
    CREATE INDEX IF NOT EXISTS idx_panel_buttons_order
        ON control_panel_buttons(panel_id, position, id);
`);

function createControlPanel(panel) {
    db.prepare(`
        INSERT INTO control_panels (
            id, guild_id, name, control_channel_id, target_channel_id,
            default_mode, initial_content, initial_embed_json,
            panel_content, panel_embed_json, operator_role_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        panel.id,
        panel.guild_id,
        panel.name,
        panel.control_channel_id,
        panel.target_channel_id,
        panel.default_mode,
        panel.initial_content ?? null,
        panel.initial_embed_json ?? null,
        panel.panel_content ?? null,
        panel.panel_embed_json ?? null,
        panel.operator_role_id ?? null,
        panel.created_by ?? null
    );
    return getControlPanel(panel.guild_id, panel.id);
}

function getControlPanel(guildId, identifier) {
    return db.prepare(`
        SELECT * FROM control_panels
        WHERE guild_id = ? AND (id = ? OR name = ? COLLATE NOCASE)
        LIMIT 1
    `).get(guildId, identifier, identifier);
}

function getControlPanelById(panelId) {
    return db.prepare('SELECT * FROM control_panels WHERE id = ?').get(panelId);
}

function listControlPanels(guildId) {
    return db.prepare(`
        SELECT p.*,
            (SELECT COUNT(*) FROM control_panel_buttons b WHERE b.panel_id = p.id) AS button_count
        FROM control_panels p
        WHERE p.guild_id = ?
        ORDER BY p.created_at DESC, p.name COLLATE NOCASE
    `).all(guildId);
}

const CAMPOS_PAINEL_EDITAVEIS = new Set([
    'name', 'control_channel_id', 'control_message_id', 'target_channel_id',
    'target_message_id', 'default_mode', 'initial_content',
    'initial_embed_json', 'panel_content', 'panel_embed_json',
    'operator_role_id', 'active'
]);

function updateControlPanel(panelId, changes) {
    const entradas = Object.entries(changes).filter(([campo]) => CAMPOS_PAINEL_EDITAVEIS.has(campo));
    if (entradas.length === 0) return 0;
    const sets = entradas.map(([campo]) => `${campo} = ?`).join(', ');
    const valores = entradas.map(([, valor]) => valor);
    return db.prepare(`
        UPDATE control_panels
        SET ${sets}, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `).run(...valores, panelId).changes;
}

function deleteControlPanel(panelId) {
    return db.prepare('DELETE FROM control_panels WHERE id = ?').run(panelId).changes;
}

function addControlPanelButton(button) {
    const result = db.prepare(`
        INSERT INTO control_panel_buttons (
            panel_id, button_key, label, style, emoji, action_mode,
            content, embed_json, target_channel_id, required_role_id, position, enabled
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        button.panel_id,
        button.button_key,
        button.label,
        button.style ?? 'primary',
        button.emoji ?? null,
        button.action_mode,
        button.content ?? null,
        button.embed_json ?? null,
        button.target_channel_id ?? null,
        button.required_role_id ?? null,
        button.position ?? 0,
        button.enabled === false ? 0 : 1
    );
    return getControlPanelButton(button.panel_id, button.button_key);
}

function getControlPanelButton(panelId, buttonKey) {
    return db.prepare(`
        SELECT * FROM control_panel_buttons
        WHERE panel_id = ? AND button_key = ?
        LIMIT 1
    `).get(panelId, buttonKey);
}

function listControlPanelButtons(panelId) {
    return db.prepare(`
        SELECT * FROM control_panel_buttons
        WHERE panel_id = ?
        ORDER BY position ASC, id ASC
    `).all(panelId);
}

const CAMPOS_BOTAO_EDITAVEIS = new Set([
    'label', 'style', 'emoji', 'action_mode', 'content', 'embed_json',
    'target_channel_id', 'target_message_id', 'required_role_id',
    'position', 'enabled'
]);

function updateControlPanelButton(panelId, buttonKey, changes) {
    const entradas = Object.entries(changes).filter(([campo]) => CAMPOS_BOTAO_EDITAVEIS.has(campo));
    if (entradas.length === 0) return 0;
    const sets = entradas.map(([campo]) => `${campo} = ?`).join(', ');
    const valores = entradas.map(([, valor]) => valor);
    return db.prepare(`
        UPDATE control_panel_buttons
        SET ${sets}, updated_at = CURRENT_TIMESTAMP
        WHERE panel_id = ? AND button_key = ?
    `).run(...valores, panelId, buttonKey).changes;
}

function deleteControlPanelButton(panelId, buttonKey) {
    return db.prepare(`
        DELETE FROM control_panel_buttons
        WHERE panel_id = ? AND button_key = ?
    `).run(panelId, buttonKey).changes;
}

module.exports = {
    db,
    setAutoMessage,
    getAutoMessage,
    deleteAutoMessage,
    listAutoMessages,
    removeChannelCompletely,
    addTimer,
    getActiveTimer,
    createControlPanel,
    getControlPanel,
    getControlPanelById,
    listControlPanels,
    updateControlPanel,
    deleteControlPanel,
    addControlPanelButton,
    getControlPanelButton,
    listControlPanelButtons,
    updateControlPanelButton,
    deleteControlPanelButton
};