/** Everything about the site that changes by deployment, in one place. */
export const site = {
  name: 'TaskFlow',
  tagline: 'Plan it. Track it. Ship it.',
  description:
    'TaskFlow is one workspace for projects, sprints, chat, docs, time and people, with bug reports from your website and browser, automations, and an MCP server for your AI assistant.',
  url: 'https://www.taskflow.cybertechmind.com',
  appUrl: 'https://taskflow.cybertechmind.com',
  /**
   * Where the self-host (Docker) install guide lives. Must be publicly reachable — point it at a
   * public docs page or a public copy of infra/selfhost.
   */
  selfHostUrl: 'https://github.com/moovendhan-v/TaskTracker/tree/main/infra/selfhost',
  /**
   * How the AWS pricing card deploys TaskFlow (see components/sections/pricing.tsx):
   *
   *  - By default it offers a manual "download the template, upload it in the CloudFormation
   *    console" flow. The template ships with this site (public/cloudformation.yaml) — no S3
   *    bucket and no public GitHub repo needed.
   *  - Set `launchStackUrl` to a public HTTPS *S3* URL of the template (AWS only accepts S3 URLs
   *    here) to upgrade the card to a true one-click "Launch on AWS" button instead.
   */
  aws: {
    /** Leave empty for the manual download/upload flow; set an S3 template URL for one-click launch. */
    launchStackUrl: '',
    /** The template shipped with this site, served at the site root. Used by the download/upload flow. */
    templatePath: '/cloudformation.yaml',
    /** Region the CloudFormation console opens in. */
    region: 'us-east-1',
    /** Stack name prefilled in the one-click console link. */
    stackName: 'taskflow',
  },
  marketplace: {
    /** Flip to true once the AWS Marketplace listing is live, to show it on the page again. */
    enabled: false,
    /** Replace with the product's AWS Marketplace listing once it is published. */
    url: 'https://aws.amazon.com/marketplace',
  },
  /** Shown on the pricing card. Keep it in step with how the product is distributed. */
  /** The viewer that docs pages open in. */
  md2magicUrl: 'https://md2magic.cybertechmind.com/',
  price: { amount: 'Free', unit: '', note: 'No software fees' },
} as const;
