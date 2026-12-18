const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    PermissionsBitField,
    EmbedBuilder,
    MessageFlags
} = require('discord.js');
const { listAutoMessages, getActiveTimer } = require('../database/database');

const POR_PAGINA = 10;

function tipoDoTrigger(item) {
    if (item.content && item.embed_json) return 'Mensagem + Embed';
    if (item.embed_json) return 'Embed';
    return 'Mensagem';
}

// O SQLite guarda a data em UTC; converte para timestamp do Discord (cada um vê no seu fuso)
function dataDeRegistro(item) {
    const ms = Date.parse(`${item.updated_at.replace(' ', 'T')}Z`);
    return `<t:${Math.floor(ms / 1000)}:f>`;
}

function statusDoCanal(guild, item) {
    const canal = guild.channels.cache.get(item.channel_id);
    if (!canal) return '⚠️ Canal não encontrado';

    const permissoes = canal.permissionsFor(guild.members.me);
    const precisa = [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages];
    if (!permissoes || !permissoes.has(precisa)) return '⚠️ Bot sem permissão para enviar';

    return '✅ Ativo';
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('trigger-listar')
        .setDescription('Mostra todos os canais com trigger registrado.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction) {
        const lista = listAutoMessages(interaction.guildId);

        if (lista.length === 0) {
            const vazio = new EmbedBuilder()
                .setColor(0xFEE75C)
                .setTitle('📋 Triggers registrados')
                .setDescription('Nenhum canal possui triggers registrados neste servidor.');
            return interaction.reply({ embeds: [vazio], flags: MessageFlags.Ephemeral });
        }

        const campos = lista.map(item => {
            const canal = interaction.guild.channels.cache.get(item.channel_id);
            const nome = canal ? `#${canal.name}` : '#canal-removido';

            const linhas = [
                `**ID:** \`${item.channel_id}\``,
                `**Tipo:** ${tipoDoTrigger(item)}`,
                `**Gatilho:** ${item.trigger_text ? `\`${item.trigger_text}\`` : 'qualquer mensagem'}`,
                `**Registrado:** ${dataDeRegistro(item)}`,
                `**Status:** ${statusDoCanal(interaction.guild, item)}`
            ];

            const timer = getActiveTimer(item.channel_id);
            if (timer) {
                linhas.push(`**⏱️ Timer ativo:** termina <t:${timer.ends_at}:R>`);
            }

            return { name: nome, value: linhas.join('\n') };
        });

        // Divide em páginas de 10 canais por embed
        const embeds = [];
        for (let i = 0; i < campos.length; i += POR_PAGINA) {
            const pagina = Math.floor(i / POR_PAGINA) + 1;
            const total = Math.ceil(campos.length / POR_PAGINA);

            embeds.push(
                new EmbedBuilder()
                    .setColor(0x5865F2)
                    .setTitle(`📋 Triggers registrados (${lista.length})`)
                    .addFields(campos.slice(i, i + POR_PAGINA))
                    .setFooter({ text: `Página ${pagina} de ${total}` })
            );
        }

        await interaction.reply({ embeds: [embeds[0]], flags: MessageFlags.Ephemeral });
        for (const extra of embeds.slice(1)) {
            await interaction.followUp({ embeds: [extra], flags: MessageFlags.Ephemeral });
        }
    }
};