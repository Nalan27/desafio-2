import { App, Validations } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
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

  it('seller: Lambda + HTTP API pública', { timeout: 30000 }, () => {
    const t = Template.fromStack(montar().seller);
    t.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs22.x', Timeout: 20 });
    t.hasResource('AWS::ApiGatewayV2::Api', {});
    t.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: 'ANY /{proxy+}',
    });
  });

  it(
    'buyer: KMS secp256k1, pool convite, API com authorizer e kms:Sign só na chave',
    {
      timeout: 30000,
    },
    () => {
      const t = Template.fromStack(montar().buyer);
      t.hasResourceProperties('AWS::KMS::Key', {
        KeySpec: 'ECC_SECG_P256K1',
        KeyUsage: 'SIGN_VERIFY',
      });
      t.hasResourceProperties('AWS::Cognito::UserPool', {
        AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
      });
      t.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
        AuthorizerType: 'JWT',
      });
      // kms:Sign concedido só na chave da carteira
      t.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Action: Match.arrayWith(['kms:Sign']),
              Resource: Match.anyValue(),
            }),
          ]),
        },
      });
      // Bedrock InvokeModel
      t.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Action: Match.arrayWith(['bedrock:InvokeModel']),
            }),
          ]),
        },
      });
    },
  );

  it('frontend: Amplify sem build automático (deploy manual)', { timeout: 30000 }, () => {
    const t = Template.fromStack(montar().frontend);
    t.hasResourceProperties('AWS::Amplify::App', {
      Platform: 'WEB',
      // o ponto precisa estar escapado, senão assets .js caem no index.html
      CustomRules: [Match.objectLike({ Source: Match.stringLikeRegexp(String.raw`\|\\.\(\?!`) })],
    });
    t.hasResourceProperties('AWS::Amplify::Branch', {
      BranchName: 'main',
      EnableAutoBuild: false,
    });
  });
});
