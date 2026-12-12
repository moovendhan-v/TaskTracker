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
   * One-click "Launch on AWS" via CloudFormation. Set `launchStackUrl` to a public HTTPS URL of
   * infra/aws/cloudformation.yaml (e.g. an S3 object) once the template and AMI are published, and
   * the AWS card turns into a live Launch Stack button that opens the CloudFormation console with
   * the template preloaded. Leave it empty to show "Coming soon".
   */
  aws: {
    launchStackUrl: '',
    /** Region the Launch Stack console opens in. */
    region: 'us-east-1',
    /** Stack name prefilled in the console. */
    stackName: 'taskflow',
  },
  marketplace: {
    /** Flip to true once the AWS Marketplace listing is live, to show it on the page again. */
    enabled: false,
    /** Replace with the product's AWS Marketplace listing once it is published. */
    url: 'https://aws.amazon.com/marketplace',
  },
  /** Shown on the pricing card. Keep it in step with how the product is distributed. */
  price: { amount: 'Free', unit: '', note: 'No software fees' },
} as const;
