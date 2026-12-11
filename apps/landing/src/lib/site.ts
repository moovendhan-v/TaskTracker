/** Everything about the site that changes by deployment, in one place. */
export const site = {
  name: 'TaskFlow',
  tagline: 'Plan it. Track it. Ship it.',
  description:
    'TaskFlow is one workspace for projects, sprints, chat, docs, time and people, with bug reports from your website and browser, automations, and an MCP server for your AI assistant.',
  url: 'https://www.taskflow.cybertechmind.com',
  appUrl: 'https://taskflow.cybertechmind.com',
  /** Replace with the product's AWS Marketplace listing once it is published. */
  marketplaceUrl: 'https://aws.amazon.com/marketplace',
  /** What the AWS Marketplace listing charges. Keep it in step with the listing. */
  price: { amount: '$0.99', unit: 'per month', note: 'Billed through your AWS account' },
} as const;
