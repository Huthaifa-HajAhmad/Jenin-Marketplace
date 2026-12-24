#!/usr/bin/env bash
# Creates the Google Cloud server, its fixed IP address and the backup bucket.
# Run once in Google Cloud Shell, from the folder that holds vm-setup.sh:
#   bash create-vm.sh <project-id> <path-to-deploy-public-key>
set -euo pipefail

project=${1:?Give the Google Cloud project ID}
public_key=${2:?Give the path to the deploy SSH public key}
region=${REGION:-us-east1}
zone=${ZONE:-$region-b}
bucket="$project-jenin-backups"
account="jenin-vm@$project.iam.gserviceaccount.com"

gcloud config set project "$project"
gcloud services enable compute.googleapis.com storage.googleapis.com iam.googleapis.com

# The server may only add backups. It cannot read, change or delete them.
gcloud iam service-accounts create jenin-vm --display-name="Jenin Marketplace server"
sleep 20 # A new account takes a moment to become usable.
gcloud storage buckets create "gs://$bucket" --location="$region" \
  --uniform-bucket-level-access --public-access-prevention
lifecycle=$(mktemp)
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' >"$lifecycle"
gcloud storage buckets update "gs://$bucket" --lifecycle-file="$lifecycle"
gcloud storage buckets add-iam-policy-binding "gs://$bucket" \
  --member="serviceAccount:$account" --role=roles/storage.objectCreator

gcloud compute addresses create jenin-ip --region="$region"
gcloud compute firewall-rules create jenin-web --allow=tcp:80,tcp:443 --target-tags=jenin-web

gcloud compute instances create jenin \
  --zone="$zone" --machine-type=e2-micro \
  --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-size=30GB --boot-disk-type=pd-standard \
  --address=jenin-ip --tags=jenin-web \
  --service-account="$account" --scopes=cloud-platform \
  --metadata="backup-bucket=$bucket" \
  --metadata-from-file="startup-script=$(dirname "$0")/vm-setup.sh,deploy-key=$public_key"

echo "Server address:"
gcloud compute addresses describe jenin-ip --region="$region" --format='value(address)'
