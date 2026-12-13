// The privacy policy and the terms of use: the web game's static pages (public/legal), in Turkish and English.
// They are served by the game server next to the web game. Before a store release set SiteUrl to the public
// web address (docs/release-checklist.md); until then the online server's address is used.
namespace ChessCiv.Core
{
    public enum LegalPage { Privacy, Terms }

    public static class Legal
    {
        /// <summary>Public address of the web game, e.g. "https://chess.example.com" (no trailing slash). Empty = use the online server.</summary>
        public const string SiteUrl = "";

        /// <summary>The page's address in the interface language, or null when no address is known yet.</summary>
        public static string Url(LegalPage page, string onlineServer)
        {
            string site = (SiteUrl.Length > 0 ? SiteUrl : onlineServer ?? "").Trim().TrimEnd('/');
            if (site.Length == 0) return null;
            string file = Lang.Tr ? (page == LegalPage.Privacy ? "gizlilik.html" : "kosullar.html")
                                  : (page == LegalPage.Privacy ? "privacy.html" : "terms.html");
            return site + "/legal/" + file;
        }
    }
}
