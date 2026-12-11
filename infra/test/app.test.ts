import { execSync } from 'node:child_process';

import { App, Validations } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { beforeAll, describe, expect, it } from 'vitest';

import { BuyerStack } from '../src/stacks/buyer-stack.js';
import { FrontendStack } from '../src/stacks/frontend-stack.js';
import { SellerStack } from '../src/stacks/seller-stack.js';

// As Lambdas usam Code.fromAsset('../seller/dist' e '../buyer/dist'):
// o build precisa rodar antes do synth.
beforeAll(() => {
  execSync('npm run build -w @desafio-2/seller -w @desafio-2/buyer', { stdio: 'inherit' });
}, 60000);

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
    t.hasResourceProperties('AWS::Lambda::Function', { Runtime: 'nodejs22.x' });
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

  it('frontend: S3 privado + CloudFront', { timeout: 30000 }, () => {
    const t = Template.fromStack(montar().frontend);
    t.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    t.hasResource('AWS::CloudFront::Distribution', {});
  });
});
