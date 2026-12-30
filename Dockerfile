# Titra's own image, pinned to a release. The wrapper adds the Railway entrypoint: checked
# variables, the administrator created from variables on the first boot (before the public
# port opens), self sign-up closed on the server and not just hidden in the UI, and a notice
# page instead of a crash loop when a variable is wrong. Everything Titra keeps is in MongoDB,
# so the app service needs no volume.
FROM titraio/titra:v1.3.3

USER root
COPY --chmod=0755 railway-entrypoint.sh /railway/railway-entrypoint.sh
COPY railway-setup.mjs railway-notice.mjs /railway/
# Upstream registers the anonymous login handler unconditionally, so before 1.3.3 anyone could create
# an account over DDP even with anonymous logins switched off in Titra's settings. 1.3.3 checks the
# setting when it creates the account; this patch checks it in the handler too. The build fails
# if a new release changes that line, so the patch is never silently lost.
RUN node -e ' \
  const fs = require("fs"); \
  const f = "/app/bundle/programs/server/packages/faburem_accounts-anonymous.js"; \
  const old = "if (!options || !options.anonymous || Meteor.userId()) {"; \
  const src = fs.readFileSync(f, "utf8"); \
  if (src.split(old).length !== 2) { console.error("anonymous login patch: line not found"); process.exit(1) } \
  fs.writeFileSync(f, src.replace(old, "if (!options || !options.anonymous || Meteor.userId() || !(await Meteor.users.rawDatabase().collection(\"globalsettings\").findOne({ name: \"enableAnonymousLogins\", value: true }))) {"))' \
 && test -f /app/bundle/programs/server/npm/node_modules/meteor/npm-mongo/node_modules/mongodb/package.json
USER node
WORKDIR /app
ENTRYPOINT ["/railway/railway-entrypoint.sh"]
CMD ["node", "bundle/main.js"]
