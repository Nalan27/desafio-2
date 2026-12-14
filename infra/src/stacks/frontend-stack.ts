import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnApp, CfnBranch } from 'aws-cdk-lib/aws-amplify';
import type { Construct } from 'constructs';

// Frontend: Amplify Hosting (plano Basic, $0) com deploy manual por zip.
// A SCP da organização nega cloudfront:CreateOriginAccessControl, então
// S3 + CloudFront (OAC) não é viável nesta conta. Sem repositório
// conectado: o conteúdo sobe com `aws amplify create-deployment` +
// `start-deployment` no terminal — nunca via CI/CD.
export class FrontendStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const app = new CfnApp(this, 'SiteApp', {
      name: 'desafio-2-frontend',
      platform: 'WEB',
      // SPA: rotas internas caem no index.html.
      customRules: [
        {
          source: String.raw`</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json)$)([^.]+$)/>`,
          target: '/index.html',
          status: '200',
        },
      ],
    });
    const branch = new CfnBranch(this, 'SiteBranch', {
      appId: app.attrAppId,
      branchName: 'main',
      stage: 'PRODUCTION',
      enableAutoBuild: false,
    });

    new CfnOutput(this, 'AmplifyAppId', { value: app.attrAppId });
    new CfnOutput(this, 'AmplifyBranch', { value: branch.branchName });
    new CfnOutput(this, 'SiteUrl', {
      value: `https://${branch.branchName}.${app.attrDefaultDomain}`,
    });
  }
}
