param(
    [Parameter(Mandatory=$true)][string]$Email,
    [string]$Stack = "alaav-nexora",
    [string]$Region = "ap-south-1",
    [switch]$Resend
)
$ErrorActionPreference = "Stop"
if ($Email -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw "Enter a valid email address." }
$Pool = (aws cloudformation describe-stacks --stack-name $Stack --region $Region --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text)
if ($LASTEXITCODE -ne 0 -or -not $Pool -or $Pool -eq "None") { throw "Could not find the Cognito user pool." }
$Pool = $Pool.Trim()
$Arguments = @("cognito-idp", "admin-create-user", "--user-pool-id", $Pool, "--username", $Email, "--user-attributes", "Name=email,Value=$Email", "--desired-delivery-mediums", "EMAIL", "--region", $Region, "--query", "User.{Username:Username,Status:UserStatus}", "--output", "table")
if ($Resend) { $Arguments += @("--message-action","RESEND") }
& aws @Arguments
if ($LASTEXITCODE -ne 0) { throw "Cognito invitation failed. Check the AWS error above; do not repeatedly create the same account." }
Write-Host "Invitation requested. Ask the volunteer to check email/spam for a temporary password."
$Url = aws cloudformation describe-stacks --stack-name $Stack --region $Region --query "Stacks[0].Outputs[?OutputKey=='WebsiteUrl'].OutputValue" --output text
if ($LASTEXITCODE -eq 0 -and $Url -match '^https://') { Write-Host "Volunteer login: $($Url.Trim())#volunteer" }
