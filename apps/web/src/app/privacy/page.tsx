import type { Metadata } from "next";
import { withSocial } from "@/lib/social-metadata";
import Link from "next/link";
import { MarketingPageShell } from "@/components/landing/page-shell";

export const metadata: Metadata = withSocial({
  title: "Privacy Policy - How MyKavo Handles Your Data",
  description:
    "Learn what data MyKavo collects, why we collect it, where it is stored, how long we keep it, and how to access, export, or delete your account data.",
  keywords: [
    "MyKavo privacy policy",
    "website monitoring privacy",
    "data protection",
    "GDPR data rights",
    "SaaS privacy policy",
  ],
  alternates: { canonical: "/privacy" },
});

export default function PrivacyPolicyPage() {
  return (
    <MarketingPageShell
      eyebrowText="legal"
      title="Privacy Policy"
      intro="This policy explains, in plain English, what data MyKavo collects, why we collect it, where it lives, and the choices you have. MyKavo is operated by Dakshesh Babu, an independent developer. If anything here is unclear, email support@mykavo.app and you will get a straight answer."
      updated="December 28, 2026"
    >
      <h2>1. What data we collect</h2>
      <h3>Account data</h3>
      <p>
        When you create a MyKavo account we collect your name, email address, and a password
        (stored only as a secure hash - we never store your actual password). If you sign in with
        Google, we receive your name, email, and profile photo from Google instead. You can
        optionally add a profile photo and enable two-factor authentication, in which case we store
        your TOTP secret so we can verify your codes. At signup we check that your email address
        can actually receive mail, so alerts do not silently bounce.
      </p>
      <h3>Offer applications</h3>
      <p>
        If you apply for free access to a paid plan, we store the name, email address, website and
        note you send us, so we can decide and reply. It is deleted with your account, or when you ask us to.
      </p>
      <h3>Reviews</h3>
      <p>
        If you leave a review inside MyKavo, we store your stars, what you wrote and whether we may show
        it on our website. We only show it, with your first name, if you ticked that box. It is deleted with your account.
      </p>
      <h3>Monitoring data</h3>
      <p>
        The core of MyKavo is the data you ask us to collect: the websites and URLs you choose to
        monitor, and the snapshots we capture of those pages - screenshots, SEO metadata (titles,
        descriptions, canonical tags), links, scripts, performance timings, and uptime and SSL
        checks. We scan public pages only, and our scanner respects robots.txt. You may only add
        websites you own or are authorized to monitor.
      </p>
      <h3>WordPress plugin and Shopify app</h3>
      <p>
        If you connect a WordPress site with the MyKavo plugin, we receive the site&apos;s address
        and name, the names and version numbers of plugins, themes and WordPress itself when they
        are updated, switched on or off, and the addresses of pages you choose to monitor. From version 1.1.0 the plugin also sends
        daily counts of visits from AI crawlers such as GPTBot or ClaudeBot - by crawler name,
        with the paths they visited, never IP addresses or anything about people. If you
        install the MyKavo Shopify app, we receive the store&apos;s myshopify.com domain, its name
        and primary domain, an access token that lets us read the store&apos;s themes (stored
        encrypted), and the names of themes when they are published or edited. Neither the plugin
        nor the app reads or sends anything about your visitors or your customers: no orders,
        customer records, or personal data from your store. When you uninstall the Shopify app we
        delete its access token immediately and the store&apos;s data within 48 hours, as Shopify
        requires; your monitoring history stays in your MyKavo account until you delete it.
      </p>
      <h3 id="chrome-extension">MyKavo Chrome extension</h3>
      <p>
        The extension&apos;s SEO check runs entirely in your browser: it reads the page you open it
        on only when you click the extension, and the page&apos;s content, address and title never
        leave your browser for that check. MyKavo is contacted only when you ask it to be: when
        you press Protect (the website&apos;s address and the page you were on are sent so MyKavo
        can add it to your account), and when you open the extension on a website you connected
        (to show its monitoring status) or press Scan now. Connecting stores a token in the
        extension that can see and scan that one website only - never your password - and you can
        disconnect it from the extension menu at any time. Unless you switch off &quot;Share
        anonymous usage counts&quot; in the extension menu, it also sends anonymous counts - that it
        was installed, opened, checked a page, or that Protect, Scan now or Open MyKavo was pressed
        - with a random install number and the extension version. These counts never include a
        web address, a website name or anything from the page, and are not linked to you unless
        you connect a website, when they help us see whether the extension helped you get set up.
        The extension does not collect your browsing history.
      </p>
      <h3 id="ai-assistants">AI assistant connections (ChatGPT, Claude and other MCP clients)</h3>
      <p>
        On the Pro and Agency plans you can connect an AI assistant, such as ChatGPT or Claude, to
        your MyKavo workspace. When you approve a connection, the assistant can read your
        workspace&apos;s monitoring data through MyKavo&apos;s read-only MCP server: your websites,
        detected changes, scans, site audit results and AI crawler visit counts. It cannot change
        settings, approve changes or start scans. MyKavo sends this data to the assistant only when
        the assistant asks for it during a conversation you are having, and only for the one
        workspace you approved.
      </p>
      <p>
        To make this work we store the app&apos;s name and return address, which workspace and
        person approved it, when it was last used, and secure hashes of its access tokens (never
        the tokens themselves). We also count how many questions each workspace asks per day, to
        apply the plan&apos;s daily limit. MyKavo does not receive or store your conversations with
        the assistant, your prompts, or anything else from the AI provider. What you then share
        with the assistant is governed by that provider&apos;s own privacy policy. You can
        disconnect any assistant at any time in AI assistants in your dashboard, which stops its
        access immediately; connection records are deleted with your workspace.
      </p>
      <h3>Google Search Console</h3>
      <p>
        If you connect Google Search Console to a website, you sign in with Google and grant
        MyKavo <strong>read-only</strong> access to Search Console
        (the <code>webmasters.readonly</code> permission). MyKavo can read, never change, your
        Search Console data. We use it only to show you that website&apos;s search performance in
        your dashboard: clicks, impressions, click-through rate and average position by day, page,
        query, country, device and search appearance; the sitemaps Google has for the site; and URL
        inspection results you ask for. We also use it to email you when clicks drop sharply.
      </p>
      <p>
        The access and refresh tokens Google issues are stored encrypted (AES-256-GCM) and are never
        sent to your browser. Synced data is replaced on every daily sync, so we keep about the last
        90 days. Disconnecting Search Console in your dashboard deletes the tokens and all synced
        data at once; deleting the website or your account does the same. You can also revoke
        MyKavo&apos;s access at any time at{" "}
        <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">
          myaccount.google.com/permissions
        </a>
        .
      </p>
      <p>
        <strong>Google user data and Limited Use.</strong> MyKavo&apos;s use and transfer of
        information received from Google APIs adheres to the{" "}
        <a
          href="https://developers.google.com/terms/api-services-user-data-policy"
          target="_blank"
          rel="noopener noreferrer"
        >
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. We do not sell Google user data, do not use it for
        advertising, do not share it with anyone except as needed to run the features above, and do
        not use it to develop, improve or train generalized AI or machine-learning models. Search
        Console data reaches an AI provider only when you ask for it, in two cases. When you ask the
        AI Keyword Agent to write a post for a search you already rank for, that search phrase is
        sent to Anthropic to write the post. When you ask Ask Kavo something that needs your Search
        Console data, the searches, pages and figures it reads are sent to Anthropic to write your
        answer. Anthropic does not use them to train its models.
      </p>
      <h3>Billing data</h3>
      <p>
        Payments are processed by Dodo Payments, our merchant of record. Your card number goes
        directly to Dodo Payments and never touches MyKavo servers - we never see or store card
        details. We keep only the subscription records we need to know which plan your account is
        on.
      </p>
      <h3>How you use MyKavo</h3>
      <p>
        To understand how MyKavo is used and to help people who get stuck, we keep a record in our
        own database of how you use the product: which dashboard pages and app screens you open
        and when, the days you use the web dashboard, the Android app, the WordPress plugin, the
        Shopify app, the Chrome extension or an AI assistant connection, your app version, and the type of browser or
        device you sign in from. It records page and screen names only - never what you type or
        what is on the page. Only the MyKavo team can see it, it is not shared with anyone, and it
        is deleted with your account.
      </p>
      <p>
        In Ask Kavo we count your questions and the fixes you approve, and we keep your thumbs up or
        down on an answer so we can improve it. We store which answer it was and which way you
        voted, not the question or the answer. These are deleted with your account too.
      </p>
      <h3>Analytics and product emails</h3>
      <p>
        We use Google Analytics 4 and Microsoft Clarity on our public marketing pages (not inside
        the app dashboard) to understand how visitors find and use the site. Clarity records
        anonymised heatmaps and session replays of those public pages, with typed input masked. When you sign up, your name and email may
        also be added to a private mailing list so we can send occasional product updates. You can
        opt out of these emails at any time by contacting{" "}
        <a href="mailto:support@mykavo.app">support@mykavo.app</a>.
      </p>

      <h2>2. Why we collect it</h2>
      <ul>
        <li>
          <strong>To provide the service</strong> - scanning your pages, comparing them against
          baselines, and showing you what changed requires storing snapshots and scan history.
        </li>
        <li>
          <strong>To alert you</strong> - we use your email address to send change alerts,
          scan-failure notices, and other transactional messages about your account.
        </li>
        <li>
          <strong>To bill you</strong> - subscription records let us enforce plan limits and keep
          your Pro features active.
        </li>
        <li>
          <strong>To improve the product</strong> - aggregate analytics on marketing pages, the
          usage records described above, and occasional product-update emails help us build the
          right features.
        </li>
      </ul>
      <p>
        We do not sell your data. We do not share it with advertising networks. There is no
        cookie-based ad tracking anywhere on MyKavo.
      </p>

      <h3 id="business-outreach">Business outreach emails</h3>
      <p>
        We sometimes send a short, one-to-one email about MyKavo to people at businesses that
        manage websites, such as web design, SEO and website maintenance agencies. If you received
        one, this is how it works:
      </p>
      <ul>
        <li>
          <strong>What we hold</strong> - your name, job title, business email address, company,
          company website, country and time zone, plus short notes on public information about your
          company (for example the services it lists) that we used to write the email.
        </li>
        <li>
          <strong>Where it came from</strong> - publicly available professional and company
          information, found through the data provider Clay and your company&apos;s own website.
        </li>
        <li>
          <strong>Why, and on what basis</strong> - to tell you about a product relevant to your
          work. We rely on legitimate interests (UK GDPR and EU GDPR Article 6(1)(f)), and we only
          email business addresses at companies, never personal addresses.
        </li>
        <li>
          <strong>Opting out</strong> - reply &quot;unsubscribe&quot; to any email, or write to{" "}
          <a href="mailto:support@mykavo.app">support@mykavo.app</a>, and we will not email you
          again. We keep only your email address on a do-not-contact list so that we never contact
          you by mistake in future.
        </li>
        <li>
          <strong>How long we keep it</strong> - if you do not reply, we delete your details within
          6 months of our last email, apart from the do-not-contact list entry if you opted out.
        </li>
      </ul>
      <p>
        You can ask us for a copy of this data, ask us to correct or delete it, or object to it
        being used, at any time, using the contact details below. We never sell or share outreach
        data.
      </p>

      <h2>3. Where your data lives (subprocessors)</h2>
      <p>
        MyKavo runs on a small set of infrastructure providers. Each one processes data only so we
        can deliver the service:
      </p>
      <table>
        <thead>
          <tr>
            <th>Provider</th>
            <th>Purpose</th>
            <th>Data involved</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Netlify (US)</td>
            <td>Application hosting</td>
            <td>App traffic, request logs</td>
          </tr>
          <tr>
            <td>Supabase (US)</td>
            <td>PostgreSQL database</td>
            <td>Account data, monitoring data, scan history</td>
          </tr>
          <tr>
            <td>Cloudflare</td>
            <td>DNS and R2 object storage</td>
            <td>Screenshots and scan images</td>
          </tr>
          <tr>
            <td>Dodo Payments</td>
            <td>Billing (merchant of record)</td>
            <td>Payment details, subscription status</td>
          </tr>
          <tr>
            <td>Resend</td>
            <td>Transactional email</td>
            <td>Your email address, alert content</td>
          </tr>
          <tr>
            <td>Customer.io (US) and Brevo</td>
            <td>Welcome email, tips, product news and offers. You can unsubscribe in one click</td>
            <td>Your email address, your first name, and simple facts about your account the email mentions, such as your website address and how many changes were found</td>
          </tr>
          <tr>
            <td>Sentry (US)</td>
            <td>Error alerts, so we can find and fix faults in MyKavo</td>
            <td>Technical error details (what failed, where in our code, internal ids and page path). Email addresses, website addresses, messages and page content are removed or never read before anything is sent</td>
          </tr>
          <tr>
            <td>Anthropic (US)</td>
            <td>AI Website Insights (change explanations, weekly summaries), the AI Keyword Agent (business profile, keyword research, post drafts) and Ask Kavo (answers to your questions)</td>
            <td>Details of detected changes and website status counts; the public text of your website&apos;s pages, your business details, the keywords you choose and any notes you add to a post; your Ask Kavo questions, the pictures you attach to them and what Kavo reads to answer them; not used to train AI models</td>
          </tr>
          <tr>
            <td>Google</td>
            <td>Optional Google sign-in, optional Search Console connection (read-only), Analytics 4 on marketing pages, private mailing-list sheet</td>
            <td>Sign-in profile, your Search Console data (read only, when you connect it), anonymized page analytics, signup name and email</td>
          </tr>
          <tr>
            <td>Clay (US)</td>
            <td>Finding business contacts for outreach emails</td>
            <td>Business contact and public company information (see Business outreach emails above)</td>
          </tr>
          <tr>
            <td>Google Workspace (Gmail)</td>
            <td>Sending and receiving business outreach emails</td>
            <td>Recipient name, business email address and the email exchanged</td>
          </tr>
        </tbody>
      </table>

      <h2>4. Cookies</h2>
      <p>
        MyKavo uses essential session cookies to keep you signed in, stores your theme preference
        in your browser&apos;s localStorage, and loads Google Analytics and Microsoft Clarity
        cookies on public marketing pages only. That is the full list - no advertising cookies, no third-party trackers inside
        the app. The details are in our <Link prefetch={false} href="/cookies">Cookie Policy</Link>.
      </p>

      <h2>5. How long we keep data</h2>
      <p>
        Scan history is retained according to your plan: 30 days on Free and 1 year on Pro. Older
        snapshots and screenshots are cleaned up as they age out of your retention window. Account
        data is kept for as long as your account exists. You can delete it yourself at
        any time at the end of your <a href="/dashboard/settings#delete-account">Settings</a> page: your account and
        monitoring data are deleted from our live systems, and copies in our database backups are
        removed automatically within six months. We keep the reason you gave, if any, without your
        name or email.
      </p>

      <h2>6. Your rights</h2>
      <p>You can, at any time:</p>
      <ul>
        <li>
          <strong>Access</strong> the data we hold about you - most of it is already visible in
          your dashboard.
        </li>
        <li>
          <strong>Export</strong> a copy of your account and monitoring data by requesting it
          through support.
        </li>
        <li>
          <strong>Correct</strong> your name, email, or profile details from your account
          settings.
        </li>
        <li>
          <strong>Delete</strong> your account and all associated data from your{" "}
          <a href="/dashboard/settings#delete-account">Settings</a> page, or by emailing{" "}
          <a href="mailto:support@mykavo.app">support@mykavo.app</a>.
        </li>
        <li>
          <strong>Opt out</strong> of product-update emails at any time via the same address.
        </li>
      </ul>
      <p>We respond to requests as quickly as we can, normally within a few business days.</p>

      <h2>7. Security</h2>
      <p>Reasonable, practical measures protect your data:</p>
      <ul>
        <li>All traffic to and from MyKavo is encrypted with TLS.</li>
        <li>Passwords are stored only as secure hashes, never in plain text.</li>
        <li>Optional two-factor authentication (TOTP) is available on every account.</li>
        <li>
          Storage credentials are scoped to the minimum access needed - for example, the
          screenshot store can only touch its own bucket.
        </li>
        <li>Card numbers never reach our systems; Dodo Payments handles all payment data.</li>
      </ul>
      <p>
        No system is perfectly secure, but if we ever become aware of a breach affecting your data,
        we will notify you promptly.
      </p>

      <h2>8. Children</h2>
      <p>
        MyKavo is not intended for anyone under 16. You must be at least 16 years old to create an
        account. We do not knowingly collect data from children; if you believe a child has created
        an account, contact us and we will delete it.
      </p>

      <h2>9. Changes to this policy</h2>
      <p>
        We may update this policy as the product evolves. When we do, we will update the date at
        the top of this page, and for meaningful changes we will let you know by email or an
        in-app notice. Continued use of MyKavo after a change means you accept the updated policy.
      </p>

      <h2>10. Governing law and contact</h2>
      <p>
        MyKavo is operated by Dakshesh Babu, and this policy is governed by the laws of India. For
        any privacy question, data request, or concern, email{" "}
        <a href="mailto:support@mykavo.app">support@mykavo.app</a>. You will hear back from a
        human.
      </p>
    </MarketingPageShell>
  );
}
