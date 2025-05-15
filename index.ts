import * as pulumi from "@pulumi/pulumi";
import * as gcp from "@pulumi/gcp";
import * as fs from "fs";
import * as childProcess from "child_process";
import * as path from "path";

// Create a GCP resource (Storage Bucket) in the EU region
const bucket = new gcp.storage.Bucket("robotmotel-bucket", {
    location: "EU",
    website: {
        mainPageSuffix: "index.html"
    },
    uniformBucketLevelAccess: true,
});

// Upload the index.html file to the bucket
const indexHtml = new gcp.storage.BucketObject("index.html", {
    bucket: bucket.name,
    source: new pulumi.asset.FileAsset("index.html")
});

// Allow public access to the bucket
const bucketAcl = new gcp.storage.BucketIAMBinding("robotmotel-bucket-acl", {
    bucket: bucket.name,
    role: "roles/storage.objectViewer",
    members: ["allUsers"]
});

// Read public SSH key
const sshKey = new gcp.oslogin.SshPublicKey("robotmotel-ssh-key", {
    user: "ubuntu",
    key: fs.readFileSync(path.join(process.cwd(), "keys", "robotmotel-key.pub")).toString()
});

// Create the cheapest instance with a public IP address and ssh access
const instance = new gcp.compute.Instance("robotmotel-instance", {
    machineType: "e2-micro",
    zone: "europe-west1-a",
    bootDisk: {
        initializeParams: {
            image: "debian-11-bullseye-v20240508"
        }
    },
    networkInterfaces: [{
        network: "default",
        subnetwork: "default"
    }],
    allowStoppingForUpdate: true,
    deletionProtection: true,
    metadata: {
        sshKeys: `ubuntu:${sshKey.key}`
    }
});


// Export the DNS name of the bucket
export const bucketName = bucket.url;
export const bucketEndpoint = pulumi.interpolate`https://storage.googleapis.com/${bucket.name}`;
