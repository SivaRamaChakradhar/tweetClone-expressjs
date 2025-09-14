const express = require('express')
const path = require('path')
const {open} = require('sqlite')
const sqlite3 = require('sqlite3')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcrypt')
const app = express()
app.use(express.json())

const dbPath = path.join(__dirname, 'twitterClone.db')

let db = null
const initializeDBAndServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server is running')
    })
  } catch (e) {
    console.log(`Error: ${e.Message()}`)
    process.exit()
  }
}

initializeDBAndServer()

//authentication Token
const authenticationToken = async (request, response, next) => {
  let jwtToken
  const authHeader = request.headers['authorization']
  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }
  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'MY_SECRET_TOKEN', (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        next()
      }
    })
  }
}

//1.register
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body
  if (password.length < 6) {
    response.status(400)
    response.send('Password is too short')
    return
  }
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(selectUserQuery)
  if (dbUser === undefined) {
    const hashedPassword = await bcrypt.hash(password, 10)
    const createUserQuery = `
        INSERT INTO 
            user(username, password, name, gender)
        VALUES(
            '${username}',
            '${hashedPassword}',
            '${name}',
            '${gender}'
            )
    `
    await db.run(createUserQuery)
    response.status(200)
    response.send('User created successfully')
  } else {
    response.status(400)
    response.send('User already exists')
  }
})

//2.login
app.post('/login/', async (request, response) => {
  const {username, password} = request.body
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(selectUserQuery)
  if (dbUser === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    const isPasswordMatched = await bcrypt.compare(password, dbUser.password)
    if (isPasswordMatched === true) {
      const payload = {username: username}
      const jwtToken = jwt.sign(payload, 'MY_SECRET_TOKEN')
      response.send({jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  }
})

//3.feed
app.get(
  '/user/tweets/feed/',
  authenticationToken,
  async (request, response) => {
    const {username} = request
    const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
    const dbUser = await db.get(getUserIdQuery)
    const user_id = dbUser.user_id
    const getLatesttweetQuery = `
      SELECT
        user.username,
        tweet.tweet,
        tweet.date_time AS dateTime
      FROM
        follower
          INNER JOIN
        tweet ON follower.following_user_id = tweet.user_id
          INNER JOIN
        user ON tweet.user_id = user.user_id
      WHERE
        follower.follower_user_id = '${user_id}'
      ORDER BY tweet.date_time DESC
      LIMIT 4;
    `
    const tweets = await db.all(getLatesttweetQuery)
    response.send(tweets)
  },
)

//4.following
app.get('/user/following/', authenticationToken, async (request, response) => {
  const {username} = request
  const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(getUserIdQuery)
  const user_id = dbUser.user_id
  const getfollowingQuery = `
    SELECT 
      name
    FROM
      follower
      INNER JOIN
      user ON follower.following_user_id = user.user_id
    WHERE follower.follower_user_id = '${user_id}';
  `
  const followingUsers = await db.all(getfollowingQuery)
  response.send(followingUsers)
})

//5.followers
app.get('/user/followers/', authenticationToken, async (request, response) => {
  const {username} = request
  const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(getUserIdQuery)
  const user_id = dbUser.user_id
  const getFollowersQuery = `
    SELECT name
    FROM follower
    INNER JOIN user
      ON follower.follower_user_id = user.user_id
    WHERE follower.following_user_id = '${user_id}';
  `
  const getFollowers = await db.all(getFollowersQuery)
  response.send(getFollowers)
})

//6.tweetId
app.get('/tweets/:tweetId/', authenticationToken, async (request, response) => {
  const {username} = request
  const {tweetId} = request.params
  const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(getUserIdQuery)
  const user_id = dbUser.user_id

  const checkTweetQuery = `
    SELECT tweet.tweet_id
    FROM tweet
    INNER JOIN follower
      ON tweet.user_id = follower.following_user_id
    WHERE follower.follower_user_id = '${user_id}' 
     AND tweet.tweet_id = '${tweetId}';
    `
  const tweetAccess = await db.get(checkTweetQuery)
  if (!tweetAccess) {
    return response.status(401).send('Invalid Request')
  }

  const getTweetDetailsQuery = `
      SELECT
        tweet.tweet,
        tweet.date_time AS dateTime,
        COUNT(DISTINCT like.like_id) AS likes,
        COUNT(DISTINCT reply.reply_id) AS replies
      FROM tweet
      LEFT JOIN like ON tweet.tweet_id = like.tweet_id
      LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
      WHERE tweet.tweet_id = '${tweetId}';
    `
  const getTweet = await db.get(getTweetDetailsQuery)
  response.send(getTweet)
})

//7.likes
app.get(
  '/tweets/:tweetId/likes/',
  authenticationToken,
  async (request, response) => {
    const {username} = request
    const {tweetId} = request.params
    const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
    const dbUser = await db.get(getUserIdQuery)
    const user_id = dbUser.user_id

    const checkTweetQuery = `
    SELECT tweet.tweet_id
    FROM tweet
    INNER JOIN follower
      ON tweet.user_id = follower.following_user_id
    WHERE follower.follower_user_id = '${user_id}' 
     AND tweet.tweet_id = '${tweetId}';
    `
    const tweetAccess = await db.get(checkTweetQuery)
    if (!tweetAccess) {
      return response.status(401).send('Invalid Request')
    }
    const getLikesQuery = `
      SELECT user.username
      FROM like
      INNER JOIN user
        ON like.user_id = user.user_id
      WHERE like.tweet_id = '${tweetId}';
    `
    const likes = await db.all(getLikesQuery)
    const likesArray = likes.map(like => like.username)
    response.send({likes: likesArray})
  },
)

//8. replies
app.get(
  '/tweets/:tweetId/replies/',
  authenticationToken,
  async (request, response) => {
    const {username} = request
    const {tweetId} = request.params
    const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
    const dbUser = await db.get(getUserIdQuery)
    const user_id = dbUser.user_id

    const checkTweetQuery = `
    SELECT tweet.tweet_id
    FROM tweet
    INNER JOIN follower
      ON tweet.user_id = follower.following_user_id
    WHERE follower.follower_user_id = '${user_id}' 
     AND tweet.tweet_id = '${tweetId}';
    `
    const tweetAccess = await db.get(checkTweetQuery)
    if (!tweetAccess) {
      return response.status(401).send('Invalid Request')
    }

    const getRepliesQuery = `
      SELECT user.name, reply.reply
      FROM reply
      INNER JOIN user
        ON reply.user_id = user.user_id
      WHERE reply.tweet_id = '${tweetId}';
    `
    const replies = await db.all(getRepliesQuery)

    response.send({replies})
  },
)

//9. tweets
app.get('/user/tweets/', authenticationToken, async (request, response) => {
  const {username} = request
  const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(getUserIdQuery)
  const user_id = dbUser.user_id

  const getTweet = `
    SELECT
      tweet.tweet,
      COUNT(DISTINCT like.like_id) AS likes,
      COUNT(DISTINCT reply.reply_id) AS replies,
      tweet.date_time AS dateTime
    FROM tweet
    LEFT JOIN like ON tweet.tweet_id = like.tweet_id
    LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
    WHERE tweet.user_id = '${user_id}'
    GROUP BY tweet.tweet_id;
  `
  const tweets = await db.all(getTweet)
  response.send(tweets)
})

//10. tweets
app.post('/user/tweets/', authenticationToken, async (request, response) => {
  const {username} = request
  const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(getUserIdQuery)
  const user_id = dbUser.user_id
  const {tweet} = request.body
  const insertQuery = `
    INSERT INTO 
      tweet(tweet, user_id, date_time)
    VALUES(
      '${tweet}',
      '${user_id}',
      datetime('now')
    );
  `
  await db.run(insertQuery)
  response.send('Created a Tweet')
})

//11. delete
app.delete(
  '/tweets/:tweetId/',
  authenticationToken,
  async (request, response) => {
    const {username} = request
    const {tweetId} = request.params
    const getUserIdQuery = `SELECT * FROM user WHERE username = '${username}';`
    const dbUser = await db.get(getUserIdQuery)
    const user_id = dbUser.user_id

    const checkTweetQuery = `
      SELECT tweet.tweet_id
      FROM tweet
      WHERE user_id = '${user_id}' 
      AND tweet_id = '${tweetId}';
    `
    const tweetAccess = await db.get(checkTweetQuery)
    if (!tweetAccess) {
      return response.status(401).send('Invalid Request')
    }

    const removeTweet = `
    DELETE FROM tweet WHERE tweet_id = '${tweetId}';
  `
    await db.run(removeTweet)
    response.send('Tweet Removed')
  },
)
module.exports = app
