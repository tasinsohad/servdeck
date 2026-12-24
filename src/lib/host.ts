/** True on AWS Amplify Hosting, whose runtime sets this name. */
export const onAmplify = () => Boolean(process.env.AMPLIFY_APP_NAME)
