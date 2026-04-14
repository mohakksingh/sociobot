import { Telegraf } from "telegraf";
import { message } from "telegraf/filters";
import userModel from "./src/models/User.js";
import eventModel from "./src/models/Event.js";
import connectDb from "./src/config/db.js";
import OpenAI from "openai";

const bot = new Telegraf(process.env.BOT_TOKEN);

const openai = new OpenAI({
  apiKey: process.env["OPENAI_KEY"],
});

try {
  connectDb();
  console.log("Database connected successfully");
} catch (err) {
  console.log(err);
  process.kill(process.pid, "SIGTERM");
}

bot.start(async (ctx) => {
  console.log("ctx", ctx);

  const from = ctx.update.message.from;

  try {
    await userModel.findOneAndUpdate(
      {
        tgId: from.id,
      },
      {
        $setOnInsert: {
          firstName: from.first_name,
          lastName: from.last_name,
          isBot: from.is_bot,
          username: from.username,
        },
      },
      { upsert: true, new: true },
    );

    //Store the user info into db

    await ctx.reply(
      `Hey ${from.first_name}, Welcome. I will be writing highly engaging content for you. Just send me a prompt and I will do the rest. `,
    );
  } catch (err) {
    console.log(err);
    await ctx.reply("Facing difficulties");
  }
});

bot.help((ctx)=>{
    ctx.reply("For support contact @quantaxd")
})

bot.command("generate", async (ctx) => {
  const from = ctx.update.message.from;

  const { message_id: waitingMessageId } = await ctx.reply(
    `Hey ${from.first_name}, I am working on generating your posts. This may take a while, please wait...`,
  );

  const {message_id:loadingStickerMsgId}=await ctx.replyWithSticker('CAACAgUAAxkBAAMaad5BJ9neu3KPll3ih8HA6NOTR3AAAmUSAAJ9qQlX-XJ5NZ33sdg7BA')

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  //get events for the user
  const events = await eventModel.find({
    tgId: from.id,
    createdAt: {
      $gte: startOfDay,
      $lte: endOfDay,
    },
  });

  if (events.length === 0) {
    await ctx.deleteMessage(waitingMessageId);
    await ctx.deleteMessage(loadingStickerMsgId);
    await ctx.reply(
      "No events found for today. Please send me some prompts to work with.",
    );
    return;
  }

  console.log("events", events);
  //make open ai call
  try {
    const chatCompletion = await openai.chat.completions.create({
      messages: [
        {
          role: "system",
          content:
            "You are a senior copywriter. You will be given some prompts throughout the day and you have to generate highly engaging social media posts for the same. Make sure the posts are trendy and can get high engagement.",
        },
        {
          role: "user",
          content: `Write it like a human,for humans.Craft three engaging social media posts tailored for LinkedIn, Facebook and Twitter audience.Use simple language .Use given time labels just to understand the order of the event, don't mention the time in the posts. Each post should creatively highlight the following events. Ensure the tone is conversational and impactful. Focus on engaging the respective platform's audience ,encouraging interaction, and driving interest in the events:
                    ${events.map((event) => event.text).join(", ")}`,
        },
      ],
      model: process.env["OPENAI_MODEL"] || "gpt-3.5-turbo",
    });

    console.log("completion: ", chatCompletion);
    //store token count

    await userModel.findOneAndUpdate(
      {
        tg: from.id,
      },
      {
        $inc: {
          promptTokens: chatCompletion.usage.prompt_tokens,
          completionTokens: chatCompletion.usage.completion_tokens,
        },
      },
    );

    await ctx.deleteMessage(waitingMessageId);
    await ctx.deleteMessage(loadingStickerMsgId);
    await ctx.reply(chatCompletion.choices[0].message.content);
  } catch (err) {
    console.log(err);
    await ctx.reply("Facing difficulties while generating the posts. Please try again later.");
  }

});

// bot.on(message('sticker'),async(ctx)=>{
//     console.log('sticker',ctx.update.message)
// })

bot.on(message("text"), async (ctx) => {
  const from = ctx.update.message.from;
  const message = ctx.update.message.text;

  try {
    await eventModel.create({
      text: message,
      tgId: from.id,
    });
    ctx.reply(
      "Noted, Keep texting me your thoughts. To generate the posts, just enter the command: /generate",
    );
  } catch (err) {
    console.log(err);
    ctx.reply("Facing difficulties");
  }
});

bot.launch();

//ENABLE GRACEFUL STOP
process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
