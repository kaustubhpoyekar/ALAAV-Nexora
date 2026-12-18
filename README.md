# ALAAV — Professional AWS Rescue Network
Team Nexora · AWS Winter Hacks 2026

## Included
- Dark professional responsive dashboard, rescue board and dedicated volunteer portal.
- Public HTTPS website delivered by API Gateway and a website Lambda (no CloudFront, local server, ChatGPT hosting or site link).
- Interactive map using bundled Leaflet and OpenStreetMap tiles. Public sighting coordinates are saved in DynamoDB; manual pin selection, editable latitude/longitude, optional device GPS, map filters, pin popups and directions links.
- AWS Cognito administrator-invited volunteer accounts, OAuth code flow with PKCE and user-specific claimed case dashboard.
- API Gateway JWT authorization for volunteer-only routes, Lambda validation, conditional DynamoDB status transitions, private S3 photo storage, optional SNS and Bedrock.
- No sample data is injected into the live AWS dashboard. Existing records without coordinates remain available on the rescue board.
- A pin is a reported sighting at a point in time, not live location tracking. GPS accuracy varies. Use only public animal sighting locations with explicit publication consent, not private addresses, sensitive animal shelters or people's locations. Never wait for an online report in an emergency.

## Deploy to your existing AWS stack (Windows)
Extract this ZIP into a new folder, e.g. D:\project folder\ALAAV-Pro. Open that folder in VS Code and the PowerShell terminal. You do NOT need to run Live Server, a Python web server, configure.py, start-demo.bat, or an HTML file directly. The actual deployed frontend is website/static/, served by the website Lambda. 

Your prior working stack was named alaav-nexora in ap-south-1. Do not delete it. The template maintains the existing resource IDs including the database, Cognito pool and domain. If you already deployed the prior public hosting update, this template updates those same website resources.

If your AWS session has expired, authenticate normally using your configured account/profile, e.g.:
```powershell
aws login --region ap-south-1
aws sts get-caller-identity
```

First validate and build:
```powershell
sam validate --lint --template-file template-public.yaml --region ap-south-1
sam build --template-file template-public.yaml
```

Deploy:
```powershell
sam deploy --guided --template-file .aws-sam/build/template.yaml --region ap-south-1
```

Enter the same stack name **alaav-nexora**, region **ap-south-1**, Cognito domain prefix **alaav-nexora-482761** (only if this is your existing parameter), and previous AlertEmail and BedrockModelId values. Leave Bedrock blank if it was off. Confirm IAM role creation; leave rollback enabled. When prompted for the SAM config filename and config environment, press Enter for defaults, not Y. Review the changeset before approving. Website resources should be added or updated; existing data resources should not be replaced or deleted. An authenticated GET route for volunteer reports is added. Cancel if unexpected replacement or deletion appears.

Display your public URL:
```powershell
aws cloudformation describe-stacks --stack-name alaav-nexora --region ap-south-1 --query "Stacks[0].Outputs[?OutputKey=='WebsiteUrl'].OutputValue" --output text
```

Open the actual returned HTTPS URL in Chrome. It should look like https://<api-id>.execute-api.ap-south-1.amazonaws.com/. Share that actual URL with your team. The URL contains neither localhost nor ChatGPT. A custom branded domain is optional and requires a domain name and AWS certificate/domain configuration. Do not enter any fake API-ID URL.

## Create and access a volunteer login
Volunteer access is deliberately invite-only so the public cannot self-assign rescue management privileges. Only an AWS administrator who has permission to create Cognito users can invite a volunteer. Use the email of a real team member who agrees to receive an invitation.

The following commands select your actual deployed Cognito pool and invite the address you enter. Cognito generates a temporary password and sends the invitation:
```powershell
$pool = aws cloudformation describe-stacks --stack-name alaav-nexora --region ap-south-1 --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text
$email = Read-Host "Enter volunteer email"
aws cognito-idp admin-create-user --user-pool-id $pool --username $email --user-attributes "Name=email,Value=$email" --desired-delivery-mediums EMAIL --region ap-south-1
```
One invitation per volunteer. Check inbox/spam for the invitation. Only if a pending invitation expired, resend via the included script's -Resend option or use Cognito's console. Never share temporary passwords or AWS credentials in chat. If an account already exists, sign in with it rather than creating a duplicate.

Alternative: in the AWS console, open Amazon Cognito in Mumbai, choose your stack's volunteer user pool, choose Users, then create a user and choose invitation by email. The exact console wording may differ.

Open the public website and select **Volunteer login** or the **Volunteer portal** in the sidebar. Click **Continue to secure sign-in**. Cognito hosts the sign-in page where you enter the invited email and temporary password, then choose a new password. It redirects back to ALAAV's volunteer portal. Use the rescue board or map to choose and claim an open case. Only the volunteer who claimed that case sees its Resolve/Release controls. If the session expires, sign in again. The ALAAV website never asks you for your AWS administrator credentials.

## Rescue map walkthrough
1. Choose New report, select animal type/observed need, and enter a public landmark.
2. Tap the map at the reported sighting, enter coordinates manually, or use current GPS (browser permission required; use only when at the animal sighting). Check accuracy and adjust the pin if needed.
3. Confirm that the pin may be made public, describe the observation, and submit. Test only with fictional report data.
4. Open Rescue map, select a colored marker or a case from the list. The details panel provides map coordinates and an external Google Maps directions link. Older text-only reports have no map pin.
5. Filter for active/urgent/resolved and load additional pages of results as needed. The map displays loaded records, not all records automatically.

The map library is bundled and served from AWS, while map image tiles are requested from OpenStreetMap's public tile service with required attribution. The external tiles and directions service require connectivity and have their own availability/usage policies. Use an appropriately contracted tile provider or Amazon Location Service for production-scale traffic.

## Verification and limits
```powershell
python -m unittest discover -s tests -v
```
Local Python tests cover domain and coordinate checks, status transitions, static website delivery, and runtime config. Frontend syntax and DOM selector checks plus a simulated frontend logic check passed. Full visual browser testing was blocked by an unavailable Chromium executable in the build environment. Real AWS deployment, Cognito email delivery, browser GPS and external map tile availability remain to be verified on your account/device.
No cloud deployment was performed by the author of this ZIP. Cloud fees may apply. Watch usage, set AWS Budgets alerts, and do not post personal or identifying information in public sample reports. The app is a hackathon prototype, not a staffed emergency response service.
