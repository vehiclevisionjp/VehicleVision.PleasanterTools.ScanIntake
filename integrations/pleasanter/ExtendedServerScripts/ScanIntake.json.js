// サイトごとの起動設定。例は README.md を参照してください。
const launchSettings = {};
const siteId = String(context.SiteId);

if (Object.prototype.hasOwnProperty.call(launchSettings, siteId)) {
    const settings = launchSettings[siteId];
    hidden.Add('VVPTScanIntakeAttachment', JSON.stringify({
        siteId: siteId,
        profileId: settings.profileId,
        mode: settings.mode,
        attachment: settings.attachment,
        url: settings.url
    }));
}
