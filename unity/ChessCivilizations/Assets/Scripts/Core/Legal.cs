// The privacy policy, the terms of use and the support page: the web game's static pages (public/legal), in Turkish and English.
// They are served by the game server next to the web game. Before a store release set SiteUrl to the public
// web address (docs/release-checklist.md); until then the online server's address is used.
namespace ChessCiv.Core
{
    public enum LegalPage { Privacy, Terms, Support }

    public static class Legal
    {
        /// <summary>Public address of the web game, e.g. "https://chess.example.com" (no trailing slash). Empty = use the online server.</summary>
        public const string SiteUrl = "";

        /// <summary>The page's address in the interface language, or null when no address is known yet.</summary>
        public static string Url(LegalPage page, string onlineServer)
        {
            string site = (SiteUrl.Length > 0 ? SiteUrl : onlineServer ?? "").Trim().TrimEnd('/');
            if (site.Length == 0) return null;
            string file = page switch
            {
                LegalPage.Privacy => Lang.Tr ? "gizlilik.html" : "privacy.html",
                LegalPage.Terms => Lang.Tr ? "kosullar.html" : "terms.html",
                _ => Lang.Tr ? "destek.html" : "support.html",
            };
            return site + "/legal/" + file;
        }
    }
}
