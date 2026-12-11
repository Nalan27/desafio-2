// App CDK do desafio-2. Deploy é MANUAL: `npm run build -w infra &&
// cd infra && npx cdk deploy` no terminal — nunca via CI/CD.

import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';

import { BuyerStack } from './stacks/buyer-stack.js';
import { FrontendStack } from './stacks/frontend-stack.js';
import { SellerStack } from './stacks/seller-stack.js';

const app = new App();

const env = {
  ...(process.env['CDK_DEFAULT_ACCOUNT'] === undefined
    ? {}
    : { account: process.env['CDK_DEFAULT_ACCOUNT'] }),
  region: process.env['CDK_DEFAULT_REGION'] ?? 'us-east-1',
};

new SellerStack(app, 'SellerStack', { env });
new BuyerStack(app, 'BuyerStack', { env });
new FrontendStack(app, 'FrontendStack', { env });

// cdk-nag 3.x: plugin de validação de política nativo do CDK.
Validations.of(app).addPlugins(new AwsSolutionsChecks(app, { verbose: true }));

app.synth();
