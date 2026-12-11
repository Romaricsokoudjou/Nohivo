/** Translation catalogues shared with the web app (src/web/locales/*.json), bundled by wrangler. */
declare module "*.json" {
  const catalog: Record<string, string>;
  export default catalog;
}
