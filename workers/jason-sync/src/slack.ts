// Slack failure alerts for the sync worker. Posts a plain message to the configured webhook.

export async function postSlackAlert(
  webhookUrl: string,
  text: string,
): Promise<void> {
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch {
    // Never let alerting failure mask the original error.
  }
}
