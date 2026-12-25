# Deployment options for the real Sable

**Contributor note, not part of the user guide.** Compared on 25 December 2026 for
[#6](https://github.com/Pritesh1980/sable/issues/6). **Nothing has been set up, and the
owner hasn't chosen yet.** Hosting prices and limits change often, so recheck the
[sources](#sources) before acting on them.

The public demo on GitHub Pages stays as it is. This is about the real app: the owner's
own library, on a phone, anywhere, with the Mac asleep.

## Recommendation

**Host it on Cloudflare Workers static assets**, at an address that is public but very hard
to guess. It costs nothing, and with no payment card on the account there's nothing to bill.

If you don't want a Cloudflare account, **Firebase Hosting** is the next simplest. It's also
free with no card, but the site goes off until the next month if it passes 10 GB. **AWS**
makes sense if you'd rather keep everything in the account you already have. That was the
September 2026 plan: the code is written but was never applied, and it needs
[changes first](#staying-with-aws).

## What the owner needs to decide

You can stop reading after this section. The rest is the evidence and the steps.

1. **Which host:** Cloudflare, Firebase or AWS.
2. **Whether the photos may sit at a public address for now.** The build includes 412 photos
   of other people's tattoo work. You accepted an unlisted address in September, but the
   guide then said there were 30.

First check that your library uses those photos at all: log in to Sable on the Mac and look
at the artists. If it doesn't, leave them out and there's nothing to decide. If it does:

| Choice | What you get | What it costs |
|---|---|---|
| **Public for now** (recommended if you're still comfortable with it) | The quickest start. Move them later | Anyone who learns the address can download nearly all of them |
| **Move them first** | Nothing private is ever public | More work before you start, including a [change to your real library](#the-photos-are-the-only-private-part) |
| **Go live without them** | A quick start with nothing private online | Artists whose photos are built in show initials until the photos are moved |

## The options compared

Each was judged on these points, most important first:

1. It works on the phone with the Mac asleep.
2. It costs about £0 a month and can't produce a surprise bill.
3. It needs little upkeep.
4. The photos are private. An unlisted address is acceptable, so this is a bonus.
5. It works offline and on a bad signal.
6. It's easy to undo or move.

The figures assume one person, under 5 GB and under 100,000 requests a month.

**At an unlisted address.** Anyone who has the address can open the photos.

| Option | Monthly cost | Can it bill you? | What counts against it | Verdict |
|---|---|---|---|---|
| **Cloudflare Workers static assets** | £0 | No, while no card is on the account | A new account. Cloudflare can rename the address, and only promises to try to give a week's notice | **First** |
| **Firebase Hosting**, Spark plan | £0 | No, unless billing is linked to the project | Goes off until next month after 10 GB. Google's pages disagree on whether 360 MB a day is a limit too | **Second** |
| **AWS S3 + CloudFront**, Free plan | Under 10p | Barely: only S3 requests are uncapped | Terraform and script changes, and a firewall that costs about $7 a month if the plan fails to start or is cancelled | **Third**, or first for one account |
| AWS S3 + CloudFront, as written today | Under 10p | **Yes, with no ceiling** | Free up to 1 TB a month, then billed. Cost alerts can arrive more than half a day late | Use the Free plan |

**With the host's own login in front.** Only the owner can open anything, but see
[why that's a poor fit](#a-login-in-front-of-the-whole-site-is-a-poor-fit).

| Option | Monthly cost | Can it bill you? | What counts against it | Verdict |
|---|---|---|---|---|
| Vercel Hobby | £0 | No | How long the login lasts isn't published. Content may be used to train AI models unless you opt out | Best of these |
| New AWS Amplify | £0 | Not for hosting | Released on 30 November 2026. Its sign-in is untried in an iPhone home-screen app | Too new |
| Cloudflare Access | £0 | No, but it asks for payment details | Signing in again at least monthly. Reports from iPhones are mixed | Weak |
| Azure Static Web Apps | £0 | Not for hosting, but the account needs a card | Users report being signed out after about 8 hours | Weak |
| Netlify private project | £0 | No | About five deploys a week use up the free credits, which takes the site down | Weak |

**On hardware you run**, reached over Tailscale. Only the owner can open anything.

| Option | Monthly cost | Can it bill you? | What counts against it | Verdict |
|---|---|---|---|---|
| Small cloud server | About £4 to £7 | Small risk | It costs money, and someone has to patch it | Only with the relay |
| Raspberry Pi at home | About 73p, after £41 or more | No | If it fails while you're away, it stays down | Only for fun |
| The Mac itself | £0 | No | Stops working when the Mac sleeps | Ruled out |

A second GitHub Pages site is ruled out too: its repository would have to be public, photos
included, and it would share browser storage with the demo. Cloudflare Pages, the older AWS
Amplify Hosting and Render are weaker versions of something above. Supabase can't host the
app on its free plan.

### Why Cloudflare rather than AWS

Both leave the photos at an unlisted address. They differ in what can go wrong and how much
there is to look after:

- **Bills.** On Cloudflare's free plan, static files are free and unlimited, and going over
  any other limit causes errors, not charges. The AWS plan doesn't bill for extra traffic
  either, though AWS can slow it down or ask you to change plan. It needs a card, S3
  requests are uncapped, and the firewall it requires costs money outside the plan.
- **Upkeep.** Cloudflare needs a settings file, a headers file, a list of files to leave out,
  one deploy command, and a secret name that has to be kept safe. AWS needs Terraform, a
  state file that exists only on the Mac, and a plan that Terraform has supported only since
  October 2026.
- **What AWS does better.** The account, Terraform and deploy script already exist. It can
  also use your own domain without moving that domain's DNS, which Cloudflare requires. That
  matters if the domain also handles your email.

## What decided it

### A login in front of the whole site is a poor fit

Several hosts can now put a login in front of every file for free. It sounds ideal, but it
works against an app that has to open offline:

- No login found is documented to last more than a month on the app's own address.
- On an iPhone, a link to another address opens in a separate Safari view whose cookies the
  installed app can't see. A login redirect should do the same, though only a 2022 Google
  guide says so. Public reports of signing back in that way are mixed.
- It adds a second login on top of Sable's own.

Being asked to sign in at a convention, on a bad signal, is the situation to avoid.

### Sable had to open offline first

Testing the real build against a host that misbehaved turned up two bugs that would have
spoiled any host. Both are fixed:

- **One bad answer from the host replaced the saved app**
  ([#320](https://github.com/Pritesh1980/sable/issues/320)). A sign-in page, an error page or
  a stalled connection now leaves it alone, and Sable opens within about 3 seconds.
- **An expired login deleted the phone's copy of the library**
  ([#321](https://github.com/Pritesh1980/sable/issues/321)). That happened whenever Sable was
  opened offline more than an hour after it was last used.

Hosts that redirect `/index.html` to `/`, as Cloudflare does by default, work without any
special setting now.

### The photos are the only private part

The code is already public, and the owner's own data never touches the host, because the
browser talks to Supabase directly. What's left is the 412 built-in photos, which are kept
out of git and exist only on the Mac.

- **An unlisted address is the only lock.** The file names can be worked out from the public
  repository, so anyone who learns the address can fetch nearly all of them.
- **It's a risk to the hosting account too.** Cloudflare can suspend an account after
  copyright complaints. An unlisted address makes one unlikely, but doesn't change the terms.

Moving the photos into the private Supabase bucket that already holds photos added in the app
fixes both, on any host. GitHub Actions could then deploy without the Mac. They're about 50 MB
against a 1 GB free allowance. It needs:

1. A one-off script, with the owner's go-ahead and a backup first, because it changes the real
   library. It has to upload the files under the owner's own path, then update every record
   that points at one: artists, and also favourites, boards and ideas. Check the result before
   taking the public copies away.
2. A "Download all photos to this phone" action. The service worker keeps only photos served
   from the app's own address, so photos that arrive by sync aren't available offline. That
   gap exists today for any photo added on another device.
3. Care with the free plan. Photos, login and sync share one 5 GB monthly download allowance
   (about 100 full downloads of the photos), and going well over it can block login too.

On Cloudflare there's an alternative: a small script that guards only the photo folders and
leaves the rest of the app open. Photos already viewed would stay available offline and the
app would need only a small change, but it's login code that someone has to maintain, and
nobody has built or tested it.

### One risk no host removes

Login and sync depend on Supabase's free plan, which pauses a project that looks idle. It sent
a warning on 8 December 2026. While a project is paused Sable still opens with everything on
the phone, but nothing syncs until you resume it in the Supabase dashboard. A
[scheduled job](MAINTAINING.md#supabase-keepalive) keeps it awake, but GitHub turns that off
after 60 days without a commit. Act on any warning email from either. The only full cure is
Supabase Pro, at $25 a month.

## Before the first deployment, on any host

- [ ] **Look at the real library first.** Sable doesn't add the built-in artists to a real
  account, so an empty library means a blank app until a backup is imported.
- [ ] **Build on the Mac, from the main checkout, with the real settings:**
  `VITE_BACKEND=supabase`, the Supabase address and public key, `VITE_PRIVATE_OWNER_ID` and
  `VITE_BASE=/`. The photos and `.env.local` exist only there. A build from a fresh worktree
  has neither, and quietly produces an app with a pretend login and no sync. The deploy
  command should refuse to run if anything is missing.
- [ ] **Build with `VITE_OWNER_EMAIL` empty.** Otherwise the owner's email address ends up in
  public JavaScript, and real login doesn't use it.
- [ ] **Leave out files that aren't needed**, which cuts the upload from 100 MB to about 65 MB:
  - `assets/ort-wasm*.wasm` (27 MB), the image-search engine. Sable fetches it from a public
    CDN and never asks its own host for the copy in the build. At 25.62 MiB it's also over
    Cloudflare's 25 MiB file limit and would make the whole deploy fail.
  - `images/winners/` (8 MB), which no code uses.
  - `audit.html` and any `.ijfw` folder. Those folders hold tool logs, and one sits among the
    artist photos.
- [ ] **Send `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex` on every file.**
  Without the first, browsers tell Google Fonts and other outside services the app's address.
- [ ] **Add the new address, with its path, to Supabase's allowed redirect URLs**, or
  password-reset links won't work.
- [ ] **Never put the address in this repository, an issue, a pull request or a CI log.**
  They're all public. Keep a Cloudflare Worker's name out of the committed settings too.
- [ ] **Export a backup, and treat the address as permanent.** A new address means a new,
  empty app on the phone. Synced data comes back after login. API keys, the font size, the
  image-search index, convention line-ups and winners, offline show packs and photos still
  waiting to upload don't, and a backup doesn't include them.

## Setting up Cloudflare

1. **Owner:** create a Cloudflare account and don't add a payment method. That absence is what
   rules out a bill. Choose an account subdomain that doesn't name you or the app, because it
   appears in public certificate logs.
2. **Owner:** make a long random name for the app, and keep it in `.env.local` and your
   password manager. A mistyped or forgotten name would publish a second copy at another
   address and leave the phone on the old one.
3. **Agent:** work through the checklist above, then add the settings:
   - serve `dist/`, and send unknown paths to the app's page
     (`not_found_handling: single-page-application`);
   - set `preview_urls: false`, or every old version stays public at its own address;
   - generate `_headers` from the rules in `src/deploy/cacheControl.js`, and list the files to
     leave out in `.assetsignore`. Both have to end up inside `dist/`.
4. **Owner:** sign the deploy tool in once from the Mac.
5. **Agent:** deploy, with a command that reads the name from `.env.local` and stops if it's
   missing.
6. **Owner:** open the address in Safari on the iPhone and add it to the Home Screen. Then open
   it from the icon and log in there, because a login made in Safari doesn't carry over. From
   then on always use the icon: Safari clears a website's saved data after 7 days without a
   visit, but not an installed app's.
7. **Both:** on the real phone, check deep links, the camera, an update, a launch in airplane
   mode more than an hour after logging in, and that an artist added there appears on the Mac.

## Staying with AWS

The Terraform in `infra/` creates an ordinary pay-as-you-go distribution. To put it on
CloudFront's Free plan:

1. Require AWS provider 6.69.0 or later.
2. Remove `price_class`. The Free plan rejects it.
3. Add a firewall (`aws_wafv2_web_acl`). The plan won't work without one.
4. Attach it to the distribution with `web_acl_id`.
5. Add an `aws_pricingplanmanager_subscription` for the two of them.

`scripts/deployAws.mjs` needs changing as well. It rebuilds `dist/` and leaves out only
`audit.html`, so removing files by hand beforehand has no effect.

After applying, check that the subscription is active. If it failed, the site still works but
is on ordinary pricing, and the firewall is charged. The AWS command-line tool also needs
installing ([how](DEPLOY-AWS.md#prerequisites)). None of these changes has been tried.

## The image relay, if it goes ahead

The [relay](RELAY-ACTIVATION.md) needs a server with its own disk that runs all the time, so
none of the free static hosts can run it. A small server costs about £4 to £7 a month: AWS
Lightsail is $7 for 1 GB of memory, and Hetzner starts at €5.49 plus VAT. That's a separate
decision, and it doesn't change the choice above.

## What wasn't confirmed

- Nothing was tried on a real iPhone. The offline tests used desktop versions of the browser
  engines.
- No account was created and nothing was deployed, so sign-up steps come from the vendors' own
  pages. "No card needed" on Cloudflare is from its product page, not its terms.
- Cloudflare doesn't promise to keep an app's name out of public certificate logs. It was absent
  from the examples checked.
- Image search wasn't run from start to finish with its 27 MB file left out. A test with
  stand-in model files showed the app never asks its own host for it.
- The live library wasn't opened, so it isn't known whether it uses the built-in photos.

## Look at this again if

- the relay is approved, because a server could then host the app as well;
- the photos leave the build, because any free host would then do;
- Cloudflare starts asking for a card, or limits free static files;
- you want your own domain, or a second person needs access.

## Sources

Read on 24 and 25 December 2026. The claims that decide the ranking were checked twice, the
second time by a separate reviewer opening each page afresh.

- **Cloudflare:** [static file pricing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/),
  [limits](https://developers.cloudflare.com/workers/platform/limits/),
  [no card needed](https://www.cloudflare.com/products/workers/),
  [page redirects](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/),
  [headers](https://developers.cloudflare.com/workers/static-assets/headers/),
  [old versions' addresses](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/),
  [running a script for chosen folders](https://developers.cloudflare.com/workers/static-assets/binding/),
  [custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/),
  [platform terms](https://www.cloudflare.com/service-specific-terms-developer-platform/),
  [main terms, including copyright complaints](https://www.cloudflare.com/terms/),
  [Zero Trust sign-up](https://developers.cloudflare.com/cloudflare-one/setup/),
  [how long an Access login lasts](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
- **AWS:** [CloudFront plans](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html),
  [pay-as-you-go prices](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/),
  [firewall prices](https://aws.amazon.com/waf/pricing/),
  [how late budget alerts can be](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html),
  [Terraform support](https://github.com/hashicorp/terraform-provider-aws/blob/main/CHANGELOG.md),
  [the price class rejection](https://github.com/dmeiser/kernelworx/pull/667),
  [new Amplify prices](https://docs.aws.amazon.com/amplify/latest/userguide/pricing.html),
  [Lightsail](https://aws.amazon.com/lightsail/pricing/)
- **Other hosts:** [Firebase limits](https://firebase.google.com/docs/hosting/usage-quotas-pricing),
  [Vercel's free login](https://vercel.com/changelog/protect-production-deployments-for-free-on-every-plan),
  [Vercel's terms](https://vercel.com/legal/terms),
  [Netlify credits](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/),
  [Azure limits](https://learn.microsoft.com/en-us/azure/static-web-apps/quotas),
  [Azure's 8-hour login](https://github.com/Azure/static-web-apps/issues/761),
  [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages),
  [Render](https://render.com/docs/outbound-bandwidth),
  [Hetzner](https://www.hetzner.com/cloud/regular-performance/),
  [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)
- **Supabase:** [free plan](https://supabase.com/pricing),
  [what happens over the limits](https://supabase.com/docs/guides/platform/billing-faq),
  [paused and restricted projects](https://supabase.com/docs/guides/troubleshooting/http-status-codes)
- **iPhone:** [what is copied when an app is installed](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/),
  [the 7-day storage rule and its exemption](https://webkit.org/tracking-prevention/),
  [links that leave an installed app](https://web.dev/learn/pwa/windows)
