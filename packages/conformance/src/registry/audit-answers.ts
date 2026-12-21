/**
 * What the advisory hosts answered each audit's requests on 2026-12-12, captured by forwarding each pinned tool's
 * requests to the real host, and trimmed (R107, D-R107-03): the package document to the version the targets pin and
 * the one that fixes it, the OSV batch answer to the advisory the earlier tests name and its alias, and each advisory
 * to the fields other than its prose and version list. Every tool, run against these, prints a whole report. Keyed by
 * host, then by method and path.
 */
export const ADVISORY_ANSWERS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  "registry.npmjs.org": {
    "POST /-/npm/v1/security/advisories/bulk": {
      "minimist": [
        {
          "id": 1097678,
          "url": "https://github.com/advisories/GHSA-xvch-5gv4-984h",
          "title": "Prototype Pollution in minimist",
          "severity": "critical",
          "vulnerable_versions": ">=1.0.0 <1.2.6",
          "cwe": [
            "CWE-1321"
          ],
          "cvss": {
            "score": 9.8,
            "vectorString": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"
          }
        }
      ]
    },
    "GET /minimist": {
      "_id": "minimist",
      "name": "minimist",
      "dist-tags": {
        "latest": "1.2.6"
      },
      "versions": {
        "1.2.5": {
          "name": "minimist",
          "version": "1.2.5",
          "_id": "minimist@1.2.5",
          "dist": {
            "shasum": "67d66014b66a6a8aaa0c083c5fd58df4e4e97602",
            "tarball": "https://registry.npmjs.org/minimist/-/minimist-1.2.5.tgz",
            "fileCount": 21,
            "integrity": "sha512-FM9nNUYrRBAELZQT3xeZQ7fmMOBg6nWNmJKTcgsJeaLstP/UODVpGsr5OhXhhXg6f+qtJ8uiZ+PUxkDWcgIXLw==",
            "signatures": [
              {
                "sig": "MEQCIHwhJJC96df5g2uJ/Z2O3bWpeoTVR+vobC7mpr670NCDAiAHG/cChsUv606ls0GVUuWTa2OfWnRtykvXmtBPRCe3Cg==",
                "keyid": "SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA"
              }
            ],
            "unpackedSize": 32384,
            "npm-signature": "-----BEGIN PGP SIGNATURE-----\r\nVersion: OpenPGP.js v3.0.4\r\nComment: https://openpgpjs.org\r\n\r\nwsFcBAEBCAAQBQJearSzCRA9TVsSAnZWagAAdXQP/37gxveGMGnYPLHEtnLE\nxGoFFRWU82yPya40/uMK45UZl5S48tCIJF+QgifQl4dnRJ0pvPBobZtovjQ3\n9kD9E9my/JJEvytLoM3rIhyaMpfpr68zABVYA8MUVUHsDOIjn6HVr1UR6B7L\nj8AfsLdtmO6Sy6nb8t5TfBuDprsLbGCKqXyUXWOMOJc/9fQN5PEKMJ9bZa2d\nT5gcJ3wxWKJYRt4Wiv6ddQ5xN+4Tnc7pA9yqxz73bn6aaRgLq3c2vam0leGE\nxjVC9OX8riWiPVMJNUqGwC7qa8u59QFos1TZQ8HpBiJLP9L33UdHcYbDNAoZ\nRSSBw3gM3H+eRWIN369POOO8AFrdbAGovSmWcS9RFLDjSm8rWmB+Jx22Z1Na\nc54umOQDXuuAS8TbWsVyLvjKd+UwxHRc0h8e/gMQO2AGFQzTlJAgarCanTrz\nZBAcjJNsE6MKANRqWHobiE38viQOOGqVnCgQ5L4CwcMI7BMH7MFc4ntMLVIO\nxZPbBXHzYi5dfWucd8C11ZTN5Id4D+mdRZbUe8jePZ0WsD/xjABokZuhZziW\n90inv759CQn4JjnDKPQrZlBt+/6L3a+QQHhmNf+WWFKKPdDIpSZ395Kxmqov\nVLunRv2RigRd0r7GQGthStV+sxjCmy/ZgV56PpeFj1j1d/GvUu6/jYwG+J8X\nMbJT\r\n=myam\r\n-----END PGP SIGNATURE-----\r\n"
          },
          "main": "index.js"
        },
        "1.2.6": {
          "name": "minimist",
          "version": "1.2.6",
          "_id": "minimist@1.2.6",
          "dist": {
            "shasum": "8637a5b759ea0d6e98702cfb3a9283323c93af44",
            "tarball": "https://registry.npmjs.org/minimist/-/minimist-1.2.6.tgz",
            "fileCount": 21,
            "integrity": "sha512-Jsjnk4bw3YJqYzbdyBiNsPWHPfO++UGG749Cxs6peCu5Xg4nrena6OVxOYxrQTqww0Jmwt+Ref8rggumkTLz9Q==",
            "signatures": [
              {
                "sig": "MEUCIQC41Vp3EYBOR5hTVEP3OyA25LtgG+XqzaT1qv9TEC4BrQIgejxoLAjHu8BP1g3bwVpoFNw1lrht20mygUgDWMHpr04=",
                "keyid": "SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA"
              }
            ],
            "unpackedSize": 33202,
            "npm-signature": "-----BEGIN PGP SIGNATURE-----\r\nVersion: OpenPGP.js v4.10.10\r\nComment: https://openpgpjs.org\r\n\r\nwsFzBAEBCAAGBQJiOTl2ACEJED1NWxICdlZqFiEECWMYAoorWMhJKdjhPU1b\r\nEgJ2VmrHWQ/+M1DlrfJO6t4u34gsO6W25Ya5eyBICPBYhHGX7XHY6WAfMK54\r\nmXp06/beXLmXEExDbyYsJVeC5TX5pLQyOpi0sAJq377SR8DR2V2biVOLDiFD\r\n5lcbE04h3ccz0/J5m3dLuEzbVwi0sTJeDTAVYkBheCWhotA2RKK/4x/3Cm2v\r\n8fLvX9i9l/mAlJl2V2E9u+0oQnUBqWOtP0zbUBNe2rR/cGld6OkxxETBbsti\r\nmSEJXI36XBQ1rRQaJ5AKlnCs2ooCf8nSDWWcV4QiH0GukQRC1d7QwzCUPAFI\r\nEjMGqbIxYQbks1t9KLLheGKLXJM763NWPNU8456WJjmAbogMK75mlyC8CMSn\r\nW2EPNhEhWbfhJ7G2Kz1J0i5HPUD1REX5mean3hm6w1CJFi30lmAya9JAMvvv\r\n0ce+Xzk3CUzXn/knh+faKGIrAZELT8CnnGo0bvvSNv/UL9Z+MrtigEX1AJRS\r\nBavdDxjttMcGgdYcsCpchbcgp5sVXxT20tzakGJphkdDypQJ0QiueZKUVkIs\r\njOCfeHBIUV8Pft0LiJv5r2Xa4KbGgRcd8eUdGAAXBT++6o5cUtnnjbAlqPNP\r\nuf8DyBD/NJFd/C2Wk7m5PJkG5IjP7zErmJLbBaifeYcXTQsH2NNf+AzJh6Lx\r\n12omUQn4FF6Wk8D6cdBbhK2iPyobfxWy80o=\r\n=hKft\r\n-----END PGP SIGNATURE-----\r\n"
          },
          "main": "index.js"
        }
      },
      "time": {
        "created": "2013-06-25T08:17:16.343Z",
        "modified": "2026-03-06T07:15:54.567Z",
        "1.2.5": "2020-03-12T22:16:19.463Z",
        "1.2.6": "2022-03-22T02:50:30.352Z"
      }
    }
  },
  "api.osv.dev": {
    "POST /v1/querybatch": {
      "results": [
        {
          "vulns": [
            {
              "id": "GHSA-x84v-xcm2-53pg",
              "modified": "2024-10-21T21:42:55.896669Z"
            },
            {
              "id": "PYSEC-2018-28",
              "modified": "2023-11-08T04:00:04.815794Z"
            }
          ]
        }
      ]
    },
    "GET /v1/vulns/GHSA-x84v-xcm2-53pg": {
      "id": "GHSA-x84v-xcm2-53pg",
      "summary": "Insufficiently Protected Credentials in Requests",
      "aliases": [
        "CVE-2018-18074",
        "PYSEC-2018-28"
      ],
      "modified": "2024-10-21T21:42:55.896669Z",
      "published": "2018-10-29T19:06:46Z",
      "database_specific": {
        "severity": "HIGH",
        "github_reviewed": true,
        "github_reviewed_at": "2020-06-16T22:02:40Z",
        "nvd_published_at": "2018-10-09T17:29:00Z",
        "cwe_ids": [
          "CWE-522"
        ]
      },
      "affected": [
        {
          "package": {
            "name": "requests",
            "ecosystem": "PyPI",
            "purl": "pkg:pypi/requests"
          },
          "ranges": [
            {
              "type": "ECOSYSTEM",
              "events": [
                {
                  "introduced": "0"
                },
                {
                  "fixed": "2.20.0"
                }
              ]
            }
          ],
          "database_specific": {
            "last_known_affected_version_range": "<= 2.19.1",
            "source": "https://github.com/github/advisory-database/blob/main/advisories/github-reviewed/2018/10/GHSA-x84v-xcm2-53pg/GHSA-x84v-xcm2-53pg.json"
          }
        }
      ],
      "schema_version": "1.9.0",
      "severity": [
        {
          "type": "CVSS_V3",
          "score": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N"
        }
      ]
    },
    "GET /v1/vulns/PYSEC-2018-28": {
      "id": "PYSEC-2018-28",
      "aliases": [
        "CVE-2018-18074",
        "GHSA-x84v-xcm2-53pg"
      ],
      "modified": "2023-11-08T04:00:04.815794Z",
      "published": "2018-10-09T17:29:00Z",
      "affected": [
        {
          "package": {
            "name": "requests",
            "ecosystem": "PyPI",
            "purl": "pkg:pypi/requests"
          },
          "ranges": [
            {
              "type": "GIT",
              "repo": "https://github.com/requests/requests",
              "events": [
                {
                  "introduced": "0"
                },
                {
                  "fixed": "c45d7c49ea75133e52ab22a8e9e13173938e36ff"
                }
              ]
            },
            {
              "type": "ECOSYSTEM",
              "events": [
                {
                  "introduced": "0"
                },
                {
                  "fixed": "2.20.0"
                }
              ]
            }
          ],
          "database_specific": {
            "source": "https://github.com/pypa/advisory-database/blob/main/vulns/requests/PYSEC-2018-28.yaml"
          }
        }
      ],
      "schema_version": "1.7.3"
    }
  }
};

/**
 * What `registry.npmjs.org` answered npm's older audit endpoint on 2026-12-17, which npm asks when its bulk request
 * failed (R120): a report where the request holds a dependency tree, trimmed to the fields npm reads, and a refusal,
 * with status 400, where it holds none. Both answers said the endpoint is being retired.
 */
export const NPM_QUICK_REPORT: unknown = {
  "actions": [],
  "advisories": {
    "1097678": {
      "findings": [{ "version": "1.2.5", "paths": ["minimist"] }],
      "id": 1097678,
      "title": "Prototype Pollution in minimist",
      "severity": "critical",
      "module_name": "minimist",
      "vulnerable_versions": ">=1.0.0 <1.2.6",
      "github_advisory_id": "GHSA-xvch-5gv4-984h",
      "url": "https://github.com/advisories/GHSA-xvch-5gv4-984h"
    }
  },
  "muted": [],
  "metadata": { "vulnerabilities": { "info": 0, "low": 0, "moderate": 0, "high": 0, "critical": 1 }, "dependencies": 1, "devDependencies": 0, "optionalDependencies": 0, "totalDependencies": 1 }
};
export const NPM_QUICK_REFUSED: unknown = { "statusCode": 400, "error": "Bad Request", "message": "Invalid package tree, run  npm install  to rebuild your package-lock.json" };
