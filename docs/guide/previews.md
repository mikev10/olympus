# Viewing a change before you approve it

## Viewing a change at a gate

Where the policy has a `preview` key, a run waiting for your approval can be
opened and looked at. The view is part of the API and not of the command
line. Every request takes the API's token in the `Authorization` header:

```bash
auth="Authorization: Bearer $FACTORY_API_TOKEN"
run=http://127.0.0.1:7300/runs/<run id>
curl --request POST --header "$auth" "$run/preview"               # open it
curl --header "$auth" "$run/preview/"                             # read the page at /
curl --header "$auth" "$run/preview/app.css?v=2"                  # read any other path
curl --request DELETE --header "$auth" "$run/preview"             # close it
```

```powershell
$auth = "Authorization: Bearer $env:FACTORY_API_TOKEN"
$run = "http://127.0.0.1:7300/runs/<run id>"
curl.exe --request POST --header $auth "$run/preview"             # open it
curl.exe --header $auth "$run/preview/"                           # read the page at /
curl.exe --header $auth "$run/preview/app.css?v=2"                # read any other path
curl.exe --request DELETE --header $auth "$run/preview"           # close it
```

Opening starts a new sandbox over the tree the run's latest passing evidence
names, after checking that the tree is still that one, and runs the policy's
command in it. The tree is mounted read-only, so a server that must write
beside its source has nowhere to; `/tmp` is writable. The sandbox has no
network and publishes no port. The answer to the open says which change is
shown (`diffSha256`) and when the view closes at the latest (`closesBy`).

A run has one view at a time. It closes when you close it, when the gate is
approved, when the run is cancelled, when `maxOpenMs` is up, when the sandbox
stops, and when the host stops. Its sandbox goes with it. If Docker does not
remove the sandbox, no read is answered from then on, the close answers 500,
no closing is recorded, and the host tries again until it is gone.

An open is refused, with the reason under `refusal.reason`, when the policy
grants none (`not-granted`), the run is at no gate
(`not-awaiting-approval`), no task has passed yet (`nothing-accepted`), the
accepted tree is not what its evidence names (`tree-changed`), a view is
already open (`already-open`), or nothing listened on the port in time
(`never-listened`, with the exit code the command's start gave).

What a view does not do:

- It forwards `GET` and `HEAD` alone, with the path and the query. No body,
  no header of yours, and no upgrade to a WebSocket reaches the server, so a
  form cannot be sent and a login cannot be kept.
- Of the server's headers an answer keeps only the content type and
  encoding. A redirect shows its status and not where it points.
- Every answer is marked so that a browser runs none of its scripts and
  loads images, styles, and frames from the view alone. A page that is drawn
  by a script shows without it, and one that takes a font or an image from
  another host shows without that.
- A browser does not send the token by itself. To look at a page in one, use
  something that adds the header to addresses under this view's path and to
  nothing else: added to the whole address, it makes every request the
  browser sends there yours. A link that begins with `/` leaves the view's
  path, and is not rewritten. A link you follow goes where it points.
- A read has ten seconds, its wait behind other reads included, and an answer
  10 MiB. Past either, the read answers 502 and hands on none of the body. At
  most 32 reads wait at once.
- It connects to the one port the policy names. What the server there fetches
  from inside its own sandbox before it answers is the server's doing.

Each view opened, closed, or refused is in the run's enforcement record, with
who asked and how many reads it answered. What you see in a view is for your
own judgement: nothing read through it is kept, and it changes no check,
figure, or report. It is served by the change itself, so a page that says
its tests pass is not evidence that they do.

## Hosted previews

A host that builds a preview for each pull request, such as Vercel, may
refuse to build the ones a run opens. The cause is who the commits are from.
The pull request is opened by the account `FACTORY_GIT_TOKEN` belongs to,
but each commit in it is authored and committed by the runtime itself, by
default as `Factory runtime <runtime@factory.invalid>`. That address belongs
to no account anywhere, so a preview host that builds only for commit
authors it knows sees an author outside the team and blocks the deployment.
Vercel's project collaboration check did exactly this to the pull request of
this project's own proof run. Adding the token's account to the team does
not change it.

Set `FACTORY_COMMIT_NAME` and `FACTORY_COMMIT_EMAIL` to give the commits an
identity the preview host knows, such as a team member's name and the
address their account on the host is linked to; for an account on GitHub,
its noreply address (`<id>+<login>@users.noreply.github.com`) is one. Set
both or neither. `init` writes the two lines into `host.env`, commented out.
Both commits a run's pull request can hold, the acceptance tests it drafted
and the change, carry the identity as author and committer. The merge
commit is GitHub's, made as the token's account, as before.

The identity is a label for the host outside, not a record of who did the
work. The run's record does not hold it, and each commit's message still
says the runtime wrote it. A run's commits are rebuilt the same on a resume,
so change the identity between runs: a run resumed at `integrate` under
another identity builds a different commit, and is refused rather than
forced over its branch.

A [view at a gate](#viewing-a-change-at-a-gate) is not a hosted preview: it
has no address of its own, runs no scripts in a browser, and takes no form.

Without an identity the host knows, or to try a change before approving the
merge at `integrate` whatever the host builds:

- Deploy the run's branch yourself. The branch is `factory/<run id>` on
  `FACTORY_GIT_REPOSITORY`. Fetch it and deploy it with the preview host's
  own command line, which deploys as you and not as the commit's author:
  `git fetch origin factory/<run id>`, check it out in a separate worktree,
  and run, for Vercel, `vercel deploy` there.
- Run the change locally from that same branch.

The preview host's own page on the check is the reference for what it
allows; for Vercel, see "Troubleshoot project collaboration" in its
documentation. Nothing in a run depends on a hosted preview: the gate at
`integrate` waits for a person's approval whether or not one was built.
