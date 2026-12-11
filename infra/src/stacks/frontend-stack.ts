import { CfnOutput, RemovalPolicy, Stack, Validations, type StackProps } from 'aws-cdk-lib';
import { Distribution, ViewerProtocolPolicy } from 'aws-cdk-lib/aws-cloudfront';
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { BlockPublicAccess, Bucket, BucketEncryption, type IBucket } from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

// Frontend: S3 privado + CloudFront (OAC). O conteúdo sobe com
// `aws s3 sync frontend/dist` no deploy manual — BucketDeployment
// exigiria a pasta no synth e complicaria a esteira.
export class FrontendStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const bucket = new Bucket(this, 'SiteBucket', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    // AwsSolutions-S1: access logging desativado na demo.
    Validations.of(bucket).acknowledge({
      id: 'AwsSolutions-S1',
      reason: 'logs de acesso S3 omitidos na demo de testnet.',
    });

    const dist = new Distribution(this, 'SiteDist', {
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket as IBucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      defaultRootObject: 'index.html',
      // SPA: rotas internas caem no index.html.
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: '/index.html' },
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: '/index.html' },
      ],
    });
    for (const [id, reason] of [
      ['AwsSolutions-CFR1', 'WAF não se justifica para a demo de testnet'],
      ['AwsSolutions-CFR2', 'access logs do CloudFront omitidos na demo'],
      ['AwsSolutions-CFR3', 'access logs do CloudFront omitidos na demo'],
      ['AwsSolutions-CFR4', 'TLS do viewer já exige TLSv1.2+ no certificado padrão'],
      ['AwsSolutions-CFR5', 'conteúdo público (login é na aplicação); OAC já restrito'],
    ] as const) {
      Validations.of(dist).acknowledge({ id, reason });
    }

    new CfnOutput(this, 'SiteBucketName', { value: bucket.bucketName });
    new CfnOutput(this, 'SiteUrl', { value: `https://${dist.distributionDomainName}` });
  }
}
