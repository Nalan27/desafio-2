import { App, Validations } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { describe, expect, it } from 'vitest';

import { BuyerStack } from '../src/stacks/buyer-stack.js';
import { FrontendStack } from '../src/stacks/frontend-stack.js';
import { SellerStack } from '../src/stacks/seller-stack.js';

const montar = () => {
  const app = new App();
  const stacks = {
    seller: new SellerStack(app, 'SellerStack'),
    buyer: new BuyerStack(app, 'BuyerStack'),
    frontend: new FrontendStack(app, 'FrontendStack'),
  };
  Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
  app.synth();
  return stacks;
};

describe('app CDK', () => {
  it('sintetiza as três stacks', { timeout: 30000 }, () => {
    const stacks = montar();
    for (const stack of Object.values(stacks)) {
      expect(() => Template.fromStack(stack)).not.toThrow();
    }
  });

  it('cdk-nag não reporta erros nas stacks vazias', { timeout: 30000 }, () => {
    const stacks = montar();
    for (const stack of Object.values(stacks)) {
      const erros = Template.fromStack(stack);
      expect(erros.toJSON().Resources ?? {}).toEqual({});
    }
  });
});
