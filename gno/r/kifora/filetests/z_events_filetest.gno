// PKGPATH: gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora/filetests/z_events_filetest

// Events for alerts: a challenge, its acceptance, a move that hands the turn
// to the other player, and the end of the game.
package z_events_filetest

import (
	"testing"

	"gno.land/p/nt/testutils/v0"

	"gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora"
)

var (
	alice = testutils.TestAddress("alice")
	bob   = testutils.TestAddress("bob")
)

func main(cur realm) {
	testing.SetRealm(testing.NewUserRealm(alice))
	id := kifora.Challenge(cross(cur), 9, "6.5", "black", bob, 60)

	testing.SetRealm(testing.NewUserRealm(bob))
	kifora.Accept(cross(cur), id)

	testing.SetRealm(testing.NewUserRealm(alice))
	kifora.Play(cross(cur), id, "e5")

	testing.SetRealm(testing.NewUserRealm(bob))
	kifora.Resign(cross(cur), id)
}

// Events:
// [
//   {
//     "type": "ChallengeCreated",
//     "attrs": [
//       {
//         "key": "game",
//         "value": "1"
//       },
//       {
//         "key": "from",
//         "value": "g1v9kxjcm9ta047h6lta047h6lta047h6lzd40gh"
//       },
//       {
//         "key": "opponent",
//         "value": "g1vfhkyh6lta047h6lta047h6lta047h6l03vdhu"
//       },
//       {
//         "key": "stake",
//         "value": "0"
//       }
//     ],
//     "pkg_path": "gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora"
//   },
//   {
//     "type": "ChallengeAccepted",
//     "attrs": [
//       {
//         "key": "game",
//         "value": "1"
//       },
//       {
//         "key": "challenger",
//         "value": "g1v9kxjcm9ta047h6lta047h6lta047h6lzd40gh"
//       },
//       {
//         "key": "by",
//         "value": "g1vfhkyh6lta047h6lta047h6lta047h6l03vdhu"
//       },
//       {
//         "key": "black",
//         "value": "g1v9kxjcm9ta047h6lta047h6lta047h6lzd40gh"
//       },
//       {
//         "key": "white",
//         "value": "g1vfhkyh6lta047h6lta047h6lta047h6l03vdhu"
//       }
//     ],
//     "pkg_path": "gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora"
//   },
//   {
//     "type": "MovePlayed",
//     "attrs": [
//       {
//         "key": "game",
//         "value": "1"
//       },
//       {
//         "key": "by",
//         "value": "g1v9kxjcm9ta047h6lta047h6lta047h6lzd40gh"
//       },
//       {
//         "key": "move",
//         "value": "E5"
//       },
//       {
//         "key": "next",
//         "value": "g1vfhkyh6lta047h6lta047h6lta047h6l03vdhu"
//       },
//       {
//         "key": "deadline",
//         "value": "1234571490"
//       }
//     ],
//     "pkg_path": "gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora"
//   },
//   {
//     "type": "GameEnded",
//     "attrs": [
//       {
//         "key": "game",
//         "value": "1"
//       },
//       {
//         "key": "winner",
//         "value": "g1v9kxjcm9ta047h6lta047h6lta047h6lzd40gh"
//       },
//       {
//         "key": "loser",
//         "value": "g1vfhkyh6lta047h6lta047h6lta047h6l03vdhu"
//       },
//       {
//         "key": "payout",
//         "value": "0"
//       }
//     ],
//     "pkg_path": "gno.land/r/g1sxrhkjssta3hz5ulypy05vmcj44nk7a5fnm6wz/kifora"
//   }
// ]
