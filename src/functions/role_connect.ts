import { REST } from "@discordjs/rest";
import { RoleConnectionsAPI } from "@discordjs/core";
import sample_data from "../test/metadata.test";

export async function updateRoleConnectionsMetadata() {
    const token = process.env.DISCORD_BOT_TOKEN;
    const applicationId = process.env.DISCORD_BOT_ID;

    if (!token || !applicationId) {
        throw new Error("Missing Discord credentials in environment variables.");
    }

    const rest = new REST({ version: "10" }).setToken(token);
    const roleConnections = new RoleConnectionsAPI(rest);

    try {
        const result = await roleConnections.updateMetadataRecords(
            applicationId,
            sample_data.objects
        );

        console.log("Role connection metadata updated successfully.");

        return result;
    } catch (error) {
        console.error("Error updating role connection metadata:", error);
        throw error;
    }
}
