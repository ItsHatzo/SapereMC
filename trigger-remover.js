const {
    SlashCommandBuilder,
    PermissionFlagsBits,
    EmbedBuilder,
    MessageFlags
} = require('discord.js');
const { getAutoMessage, removeChannelCompletely } = require('../database/database');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('trigger-remover')
        .setDescription('Remove o trigger (mensagem automática) de um canal.')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addStringOption(opt => opt
            .setName('id_canal')
            .setDescription('ID do canal que será desvinculado.')
            .setRequired(true)),

    async execute(interaction) {
        const idCanal = interaction.options.getString('id_canal').trim();

        if (!/^\d{17,20}$/.test(idCanal)) {
            return interaction.reply({
                content: 'Esse não parece um ID de canal válido. Ele tem só números (17 a 20 dígitos).',
                flags: MessageFlags.Ephemeral
            });
        }

        const config = getAutoMessage(idCanal);

        // Só mexe em configurações deste servidor
        if (!config || config.guild_id !== interaction.guildId) {
            return interaction.reply({
                content: `Nenhum trigger registrado para o canal \`${idCanal}\` neste servidor.`,
                flags: MessageFlags.Ephemeral
            });
        }

        const resultado = removeChannelCompletely(idCanal);
        const canal = interaction.guild.channels.cache.get(idCanal);

        const embed = new EmbedBuilder()
            .setColor(0x57F287)
            .setTitle('🗑️ Canal desvinculado')
            .setDescription(
                `O canal ${canal ? `<#${idCanal}>` : '*(canal não encontrado no servidor)*'} ` +
                `(\`${idCanal}\`) está limpo, sem triggers ativos.`
            )
            .addFields(
                { name: 'Configuração removida', value: resultado.config > 0 ? 'Sim' : 'Não', inline: true },
                { name: 'Timers apagados', value: String(resultado.timers), inline: true }
            )
            .setFooter({ text: 'Mensagens antigas e outros canais não foram afetados.' });

        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
};